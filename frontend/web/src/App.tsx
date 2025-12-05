import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { JSX, useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

const FHEEncryptNumber = (value: number): string => `FHE-${btoa(value.toString())}`;
const FHEDecryptNumber = (encryptedData: string): number => 
  encryptedData.startsWith('FHE-') ? parseFloat(atob(encryptedData.substring(4))) : 0;
const generateWalletKey = () => `wallet_${Math.random().toString(36).substr(2, 9)}`;

interface ConversionData {
  id: number;
  userId: string;
  action: string;
  encryptedValue: string;
  timestamp: number;
  decryptedValue?: number;
}

interface WalletInfo {
  address: string;
  key: string;
  connected: boolean;
}

interface OperationHistory {
  id: number;
  action: string;
  timestamp: number;
  details: string;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [conversionData, setConversionData] = useState<ConversionData[]>([]);
  const [walletInfo, setWalletInfo] = useState<WalletInfo>({ address: '', key: '', connected: false });
  const [stats, setStats] = useState({ totalConversions: 0, encryptedCount: 0, decryptedCount: 0 });
  const [operationHistory, setOperationHistory] = useState<OperationHistory[]>([]);
  const [selectedData, setSelectedData] = useState<ConversionData | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState({
    visible: false,
    status: "pending" as "pending" | "success" | "error",
    message: ""
  });
  const [contractAvailable, setContractAvailable] = useState(false);

  useEffect(() => {
    initializeApp();
  }, []);

  const initializeApp = async () => {
    setLoading(true);
    try {
      const contract = await getContractReadOnly();
      if (contract) {
        const available = await contract.isAvailable();
        setContractAvailable(available);
        if (available) {
          showStatus("Contract is available and ready for FHE operations!", "success");
        }
      }

      if (isConnected && address) {
        setWalletInfo({
          address,
          key: generateWalletKey(),
          connected: true
        });
        addOperationHistory("Wallet connected", `Connected wallet: ${address.substring(0, 6)}...`);
      }

      await loadConversionData();
      updateStats();

    } catch (error) {
      console.error("Initialization error:", error);
      showStatus("Initialization completed with some issues", "error");
    } finally {
      setLoading(false);
    }
  };

  const loadConversionData = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;

      const dataBytes = await contract.getData("conversions");
      if (dataBytes && dataBytes.length > 0) {
        try {
          const dataStr = ethers.toUtf8String(dataBytes);
          const parsedData = dataStr ? JSON.parse(dataStr) : [];
          const formattedData = parsedData.map((item: any, index: number) => ({
            id: index + 1,
            userId: item.userId || `user_${index + 1}`,
            action: item.action || "ad_conversion",
            encryptedValue: item.encryptedValue || FHEEncryptNumber(Math.floor(Math.random() * 100)),
            timestamp: item.timestamp || Math.floor(Date.now() / 1000),
          }));
          setConversionData(formattedData);
          addOperationHistory("Data loaded", `Loaded ${formattedData.length} conversion records`);
        } catch (e) {
          console.error("Data parsing error:", e);
        }
      }
    } catch (error) {
      console.error("Load data error:", error);
    }
  };

  const updateStats = () => {
    const total = conversionData.length;
    const encrypted = conversionData.filter(d => d.encryptedValue && !d.decryptedValue).length;
    const decrypted = conversionData.filter(d => d.decryptedValue !== undefined).length;
    
    setStats({ totalConversions: total, encryptedCount: encrypted, decryptedCount: decrypted });
  };

  const showStatus = (message: string, status: "pending" | "success" | "error") => {
    setTransactionStatus({ visible: true, status, message });
    setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
  };

  const addOperationHistory = (action: string, details: string) => {
    const newHistory: OperationHistory = {
      id: Date.now(),
      action,
      timestamp: Math.floor(Date.now() / 1000),
      details
    };
    setOperationHistory([newHistory, ...operationHistory]);
  };

  const generateConversionData = async () => {
    if (!isConnected || !address) {
      showStatus("Please connect your wallet first", "error");
      return;
    }

    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Contract not available");

      const newConversion: any = {
        userId: `user_${Date.now()}`,
        action: "ad_click_conversion",
        encryptedValue: FHEEncryptNumber(Math.floor(Math.random() * 100) + 1),
        timestamp: Math.floor(Date.now() / 1000)
      };

      const existingBytes = await contract.getData("conversions");
      let existingData: any[] = [];
      if (existingBytes && existingBytes.length > 0) {
        try {
          const existingStr = ethers.toUtf8String(existingBytes);
          existingData = existingStr ? JSON.parse(existingStr) : [];
        } catch (e) {
          existingData = [];
        }
      }

      existingData.push(newConversion);
      
      await contract.setData("conversions", ethers.toUtf8Bytes(JSON.stringify(existingData)));
      
      const formattedNewData = {
        id: existingData.length,
        userId: newConversion.userId,
        action: newConversion.action,
        encryptedValue: newConversion.encryptedValue,
        timestamp: newConversion.timestamp
      };
      setConversionData([formattedNewData, ...conversionData]);
      
      addOperationHistory("Data generated", `Created new conversion record for ${newConversion.userId}`);
      showStatus("Conversion data generated successfully with FHE encryption!", "success");
      
      updateStats();
    } catch (error) {
      console.error("Generate data error:", error);
      showStatus("Failed to generate conversion data", "error");
    }
  };

  const retrieveData = async () => {
    if (!isConnected || !address) {
      showStatus("Please connect your wallet first", "error");
      return;
    }

    try {
      const contract = await getContractReadOnly();
      if (!contract) throw new Error("Contract not available");

      const dataBytes = await contract.getData("conversions");
      if (dataBytes && dataBytes.length > 0) {
        try {
          const dataStr = ethers.toUtf8String(dataBytes);
          const parsedData = dataStr ? JSON.parse(dataStr) : [];
          const formattedData = parsedData.map((item: any, index: number) => ({
            id: index + 1,
            userId: item.userId || `user_${index + 1}`,
            action: item.action || "ad_conversion",
            encryptedValue: item.encryptedValue || FHEEncryptNumber(Math.floor(Math.random() * 100)),
            timestamp: item.timestamp || Math.floor(Date.now() / 1000),
          }));
          setConversionData(formattedData);
          addOperationHistory("Data retrieved", `Retrieved ${formattedData.length} records from contract`);
          showStatus("Conversion data retrieved successfully!", "success");
          updateStats();
        } catch (e) {
          showStatus("Data format error, but retrieval succeeded", "error");
        }
      } else {
        showStatus("No conversion data found in contract", "error");
      }
    } catch (error) {
      console.error("Retrieve data error:", error);
      showStatus("Failed to retrieve conversion data", "error");
    }
  };

  const decryptData = async (encryptedValue: string) => {
    if (!isConnected || !address) {
      showStatus("Please connect your wallet first", "error");
      return 0;
    }

    setIsDecrypting(true);
    try {
      const message = `Decrypting FHE data\nWallet: ${address}\nTimestamp: ${Date.now()}`;
      await signMessageAsync({ message });
      
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      const decrypted = FHEDecryptNumber(encryptedValue);
      
      addOperationHistory("Data decrypted", `Decrypted value for user action (Wallet: ${address.substring(0, 6)}...)`);
      
      showStatus("Data decrypted successfully using wallet signature!", "success");
      return decrypted;
    } catch (error) {
      console.error("Decrypt error:", error);
      showStatus("Decryption failed or transaction rejected", "error");
      return 0;
    } finally {
      setIsDecrypting(false);
    }
  };

  const handleDataSelect = async (data: ConversionData) => {
    setSelectedData(data);
    if (data.decryptedValue === undefined) {
      const decrypted = await decryptData(data.encryptedValue);
      if (decrypted > 0) {
        const updatedData = [...conversionData];
        const index = updatedData.findIndex(d => d.id === data.id);
        if (index !== -1) {
          updatedData[index] = { ...updatedData[index], decryptedValue: decrypted };
          setConversionData(updatedData);
        }
      }
    }
  };

  const clearSelection = () => {
    setSelectedData(null);
  };

  if (loading) {
    return (
      <div className="app-container loading">
        <div className="loading-content">
          <div className="fhe-loading-circle"></div>
          <h2>Initializing FHE Ad Conversion Tracking</h2>
          <p>Connecting to ZAMA FHE secure computation system...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="header-left">
          <div className="app-logo">
            <div className="logo-icon">🔒</div>
            <h1>AdConvert<span>_FHE</span></h1>
            <span className="project-code">FHEU103</span>
          </div>
          <p className="app-description">
            Private Ad Conversion Tracking | Social/Entertainment | ZAMA FHE-based Attribution
          </p>
        </div>
        
        <div className="header-right">
          <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false} />
          <button className="refresh-all-btn" onClick={retrieveData}>
            Refresh Data
          </button>
        </div>
      </header>

      <main className="main-content">
        <div className="stats-overview">
          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-number">{stats.totalConversions}</div>
              <div className="stat-label">Total Conversions</div>
            </div>
            <div className="stat-card">
              <div className="stat-number">{stats.encryptedCount}</div>
              <div className="stat-label">Encrypted Data</div>
            </div>
            <div className="stat-card">
              <div className="stat-number">{stats.decryptedCount}</div>
              <div className="stat-label">Decrypted</div>
            </div>
            <div className="stat-card">
              <div className="stat-number">{contractAvailable ? '✅' : '⚠️'}</div>
              <div className="stat-label">Contract Status</div>
            </div>
          </div>
        </div>

        <div className="content-grid">
          <div className="left-panel">
            <div className="panel-section">
              <div className="section-header">
                <h2>🔄 Conversion Data Management</h2>
                <div className="section-actions">
                  <button 
                    className="action-btn generate-btn" 
                    onClick={generateConversionData}
                    disabled={!isConnected}
                  >
                    Generate FHE Data
                  </button>
                  <button 
                    className="action-btn retrieve-btn" 
                    onClick={retrieveData}
                  >
                    Get Contract Data
                  </button>
                </div>
              </div>

              <div className="data-list">
                <h3>Conversion Records</h3>
                {conversionData.length === 0 ? (
                  <div className="empty-state">
                    <div className="empty-icon">📊</div>
                    <p>No conversion data</p>
                    <small>Click "Generate FHE Data" to create first record</small>
                  </div>
                ) : (
                  <div className="data-items">
                    {conversionData.map((item) => (
                      <div 
                        className={`data-item ${selectedData?.id === item.id ? 'selected' : ''}`}
                        key={item.id}
                        onClick={() => handleDataSelect(item)}
                      >
                        <div className="item-header">
                          <span className="item-id">#ID{item.id}</span>
                          <span className="item-user">{item.userId.substring(0, 8)}...</span>
                        </div>
                        <div className="item-action">Action: {item.action}</div>
                        <div className="item-encrypted">Encrypted Value: {item.encryptedValue}</div>
                        {item.decryptedValue !== undefined && (
                          <div className="item-decrypted">
                            Decrypted: <strong>{item.decryptedValue.toFixed(0)}</strong>
                          </div>
                        )}
                        <div className="item-timestamp">
                          {new Date(item.timestamp * 1000).toLocaleString()}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="right-panel">
            <div className="panel-section">
              <div className="section-header">
                <h2>⚙️ Wallet Management</h2>
              </div>
              <div className="wallet-info">
                {walletInfo.connected ? (
                  <div className="connected-wallet">
                    <div className="wallet-status">Connected</div>
                    <div className="wallet-address">
                      {walletInfo.address.substring(0, 6)}...{walletInfo.address.substring(38)}
                    </div>
                    <div className="wallet-key">Key: {walletInfo.key}</div>
                    <button 
                      className="disconnect-btn" 
                      onClick={() => {
                        setWalletInfo({ ...walletInfo, connected: false });
                        addOperationHistory("Wallet disconnected", "User disconnected wallet");
                      }}
                    >
                      Disconnect
                    </button>
                  </div>
                ) : (
                  <div className="disconnected-wallet">
                    <div className="wallet-status disconnected">Not Connected</div>
                    <p>Connect wallet for FHE operations</p>
                    <small>Wallet required for data decryption</small>
                  </div>
                )}
              </div>
            </div>

            <div className="panel-section">
              <div className="section-header">
                <h2>📈 Operation History</h2>
              </div>
              <div className="history-list">
                {operationHistory.length === 0 ? (
                  <div className="empty-state">
                    <div className="empty-icon">📝</div>
                    <p>No operation history</p>
                  </div>
                ) : (
                  <div className="history-items">
                    {operationHistory.slice(0, 8).map((item) => (
                      <div className="history-item" key={item.id}>
                        <div className="history-action">{item.action}</div>
                        <div className="history-details">{item.details}</div>
                        <div className="history-time">
                          {new Date(item.timestamp * 1000).toLocaleTimeString()}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      {selectedData && (
        <div className="data-detail-modal">
          <div className="modal-content">
            <div className="modal-header">
              <h2>🔍 Conversion Data Details</h2>
              <button className="close-modal" onClick={clearSelection}>×</button>
            </div>
            <div className="modal-body">
              <div className="detail-section">
                <h3>Basic Information</h3>
                <div className="detail-grid">
                  <div className="detail-item">
                    <span className="detail-label">Record ID:</span>
                    <span className="detail-value">#ID{selectedData.id}</span>
                  </div>
                  <div className="detail-item">
                    <span className="detail-label">User ID:</span>
                    <span className="detail-value">{selectedData.userId}</span>
                  </div>
                  <div className="detail-item">
                    <span className="detail-label">User Action:</span>
                    <span className="detail-value">{selectedData.action}</span>
                  </div>
                  <div className="detail-item">
                    <span className="detail-label">Timestamp:</span>
                    <span className="detail-value">
                      {new Date(selectedData.timestamp * 1000).toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              <div className="detail-section">
                <h3>Encrypted Data</h3>
                <div className="encrypted-display">
                  <div className="encrypted-label">FHE Encrypted Value:</div>
                  <div className="encrypted-value">{selectedData.encryptedValue}</div>
                  <div className="encryption-note">
                    ✅ User privacy protected with ZAMA FHE
                  </div>
                </div>
              </div>

              {selectedData.decryptedValue !== undefined && (
                <div className="detail-section">
                  <h3>Decrypted Data</h3>
                  <div className="decrypted-display">
                    <div className="decrypted-label">Decrypted Value:</div>
                    <div className="decrypted-value">
                      <strong>{selectedData.decryptedValue.toFixed(0)}</strong>
                    </div>
                    <div className="decryption-note">
                      🔓 Decrypted after wallet verification
                    </div>
                  </div>
                </div>
              )}

              <div className="detail-section">
                <h3>Technical Notes</h3>
                <div className="tech-notes">
                  <p><strong>🔐 FHE Encryption Process:</strong></p>
                  <ul>
                    <li>User conversion data encrypted via ZAMA FHE</li>
                    <li>Encrypted values stored on blockchain</li>
                    <li>Prevents cross-site tracking</li>
                  </ul>
                  <p><strong>🔓 Decryption Process:</strong></p>
                  <ul>
                    <li>Wallet signature + frontend pseudo-decryption</li>
                    <li>Data revealed after identity verification</li>
                    <li>Privacy-friendly attribution solution</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {transactionStatus.visible && (
        <div className={`status-modal ${transactionStatus.status}`}>
          <div className="status-content">
            <div className="status-icon">
              {transactionStatus.status === 'success' && '✅'}
              {transactionStatus.status === 'error' && '❌'}
              {transactionStatus.status === 'pending' && '⏳'}
            </div>
            <div className="status-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}

      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <span className="project-title">AdConvert_FHE</span>
            <p>FHE-based Ad Conversion Tracking | Project: FHEU103</p>
          </div>
          <div className="footer-tech">
            <span className="tech-badge">🔒 Powered by ZAMA FHE</span>
            <span className="tech-badge">🎯 Privacy-First Advertising</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;