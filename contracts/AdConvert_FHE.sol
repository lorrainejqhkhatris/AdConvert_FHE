pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract AdConvert_FHE is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    error NotOwner();
    error NotProvider();
    error Paused();
    error CooldownActive();
    error InvalidBatchState();
    error ReplayDetected();
    error StateMismatch();
    error InvalidDecryptionProof();
    error BatchNotOpen();
    error BatchClosed();
    error InvalidParameter();

    event OwnerChanged(address indexed oldOwner, address indexed newOwner);
    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event PausedContract(address indexed account);
    event UnpausedContract(address indexed account);
    event CooldownSecondsChanged(uint256 oldCooldown, uint256 newCooldown);
    event BatchOpened(uint256 indexed batchId);
    event BatchClosed(uint256 indexed batchId);
    event ConversionRecorded(address indexed provider, uint256 indexed batchId, bytes32 indexed encryptedData);
    event DecryptionRequested(uint256 indexed requestId, uint256 indexed batchId, bytes32 stateHash);
    event DecryptionCompleted(uint256 indexed requestId, uint256 indexed batchId, uint256 totalConversions);

    struct DecryptionContext {
        uint256 batchId;
        bytes32 stateHash;
        bool processed;
    }

    address public owner;
    mapping(address => bool) public isProvider;
    bool public paused;
    uint256 public cooldownSeconds;
    mapping(address => uint256) public lastSubmissionTime;
    mapping(address => uint256) public lastDecryptionRequestTime;

    uint256 public currentBatchId;
    bool public isBatchOpen;

    mapping(uint256 => euint32) public encryptedConversionCounts;
    mapping(uint256 => mapping(address => ebool)) public encryptedProviderConversionFlags;
    mapping(uint256 => DecryptionContext) public decryptionContexts;

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!isProvider[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert Paused();
        _;
    }

    modifier respectCooldown(address caller, mapping(address => uint256) storage accessTime) {
        if (block.timestamp < accessTime[caller] + cooldownSeconds) {
            revert CooldownActive();
        }
        accessTime[caller] = block.timestamp;
        _;
    }

    constructor() {
        owner = msg.sender;
        emit OwnerChanged(address(0), msg.sender);
        cooldownSeconds = 60; // Default cooldown
    }

    function changeOwner(address newOwner) external onlyOwner {
        address oldOwner = owner;
        owner = newOwner;
        emit OwnerChanged(oldOwner, newOwner);
    }

    function addProvider(address provider) external onlyOwner {
        isProvider[provider] = true;
        emit ProviderAdded(provider);
    }

    function removeProvider(address provider) external onlyOwner {
            isProvider[provider] = false;
            emit ProviderRemoved(provider);
    }

    function pause() external onlyOwner whenNotPaused {
        paused = true;
        emit PausedContract(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit UnpausedContract(msg.sender);
    }

    function setCooldownSeconds(uint256 newCooldownSeconds) external onlyOwner {
        if (newCooldownSeconds == 0) revert InvalidParameter();
        uint256 oldCooldown = cooldownSeconds;
        cooldownSeconds = newCooldownSeconds;
        emit CooldownSecondsChanged(oldCooldown, newCooldownSeconds);
    }

    function openBatch() external onlyOwner whenNotPaused {
        if (isBatchOpen) revert InvalidBatchState();
        currentBatchId++;
        isBatchOpen = true;
        encryptedConversionCounts[currentBatchId] = FHE.asEuint32(0);
        emit BatchOpened(currentBatchId);
    }

    function closeBatch() external onlyOwner whenNotPaused {
        if (!isBatchOpen) revert InvalidBatchState();
        isBatchOpen = false;
        emit BatchClosed(currentBatchId);
    }

    function recordConversion(uint128 encryptedConversionValue) external onlyProvider whenNotPaused respectCooldown(msg.sender, lastSubmissionTime) {
        if (!isBatchOpen) revert BatchNotOpen();
        euint32 conversionValue = FHE.asEuint32(encryptedConversionValue);
        ebool isConversion = conversionValue.ge(FHE.asEuint32(1));
        euint32 one = FHE.asEuint32(1);
        encryptedConversionCounts[currentBatchId] = encryptedConversionCounts[currentBatchId].add(isConversion.select(one, FHE.asEuint32(0)));
        encryptedProviderConversionFlags[currentBatchId][msg.sender] = isConversion;
        emit ConversionRecorded(msg.sender, currentBatchId, FHE.toBytes32(conversionValue));
    }

    function requestBatchDecryption() external onlyOwner whenNotPaused respectCooldown(msg.sender, lastDecryptionRequestTime) {
        if (isBatchOpen) revert BatchNotClosed();
        euint32 totalConversions = encryptedConversionCounts[currentBatchId];
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(totalConversions);
        bytes32 stateHash = _hashCiphertexts(cts);
        uint256 requestId = FHE.requestDecryption(cts, this.myCallback.selector);
        decryptionContexts[requestId] = DecryptionContext({ batchId: currentBatchId, stateHash: stateHash, processed: false });
        emit DecryptionRequested(requestId, currentBatchId, stateHash);
    }

    function myCallback(uint256 requestId, bytes memory cleartexts, bytes memory proof) public {
        if (decryptionContexts[requestId].processed) revert ReplayDetected();
        DecryptionContext memory ctx = decryptionContexts[requestId];
        bytes32[] memory currentCts = new bytes32[](1);
        currentCts[0] = FHE.toBytes32(encryptedConversionCounts[ctx.batchId]);
        bytes32 currentStateHash = _hashCiphertexts(currentCts);
        if (currentStateHash != ctx.stateHash) revert StateMismatch();
        if (!FHE.checkSignatures(requestId, cleartexts, proof)) revert InvalidDecryptionProof();
        uint256 totalConversions = abi.decode(cleartexts, (uint256));
        decryptionContexts[requestId].processed = true;
        emit DecryptionCompleted(requestId, ctx.batchId, totalConversions);
    }

    function _hashCiphertexts(bytes32[] memory cts) internal pure returns (bytes32) {
        return keccak256(abi.encode(cts, address(this)));
    }

    function _initIfNeeded(euint32 storage s) internal {
        if (!FHE.isInitialized(s)) {
            s = FHE.asEuint32(0);
        }
    }

    function _requireInitialized(euint32 storage s) internal view {
        if (!FHE.isInitialized(s)) {
            revert("Ciphertext not initialized");
        }
    }
}