import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface FundData {
  id: number;
  name: string;
  encryptedValueHandle: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  timestamp: number;
  creator: string;
  isVerified?: boolean;
  decryptedValue?: number;
}

interface FundStats {
  totalFunds: number;
  totalValue: number;
  avgReturn: number;
  activeFunds: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [funds, setFunds] = useState<FundData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingFund, setCreatingFund] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newFundData, setNewFundData] = useState({ name: "", weight: "", description: "" });
  const [selectedFund, setSelectedFund] = useState<FundData | null>(null);
  const [decryptedValue, setDecryptedValue] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [stats, setStats] = useState<FundStats>({ totalFunds: 0, totalValue: 0, avgReturn: 0, activeFunds: 0 });

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized) return;
      if (fhevmInitializing) return;
      
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('FHEVM init failed:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Load failed:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setFunds([]);
        return;
      }
      
      const businessIds = await contract.getAllBusinessIds();
      const fundsList: FundData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          fundsList.push({
            id: parseInt(businessId.replace('fund-', '')) || Date.now(),
            name: businessData.name,
            encryptedValueHandle: businessId,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            timestamp: Number(businessData.timestamp),
            creator: businessData.creator,
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading fund:', e);
        }
      }
      
      setFunds(fundsList);
      calculateStats(fundsList);
    } catch (e) {
      console.error('Blockchain load failed:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setFunds([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const calculateStats = (fundsList: FundData[]) => {
    const totalFunds = fundsList.length;
    const activeFunds = fundsList.filter(f => f.publicValue1 > 0).length;
    const totalValue = fundsList.reduce((sum, f) => sum + f.publicValue2, 0);
    const avgReturn = totalFunds > 0 ? fundsList.reduce((sum, f) => sum + f.publicValue1, 0) / totalFunds : 0;
    
    setStats({ totalFunds, totalValue, avgReturn, activeFunds });
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to create" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Wait for FHEVM init" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setShowCreateModal(true);
  };

  const createFund = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setCreatingFund(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating fund with FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("No contract");
      
      const weightValue = parseInt(newFundData.weight) || 0;
      const businessId = `fund-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, weightValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newFundData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        Math.floor(Math.random() * 100),
        Math.floor(Math.random() * 1000),
        newFundData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for confirmation..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Fund created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadData();
      setShowCreateModal(false);
      setNewFundData({ name: "", weight: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Creation failed: " + (e.message || "Error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingFund(false); 
    }
  };

  const handleDecryptClick = async (businessId: string) => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    return await decryptData(businessId);
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      
      await loadData();
      
      setTransactionStatus({ visible: true, status: "success", message: "Decrypted and verified!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        await loadData();
        return null;
      }
      
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const callIsAvailable = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const result = await contract.isAvailable();
      if (result) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Contract is available" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
    } catch (e) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Contract call failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const filteredFunds = funds.filter(fund => 
    fund.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    fund.description.toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading encrypted fund system...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo-section">
          <h1>IndexShieldProFhe</h1>
          <p>Confidential DeFi Index Fund Shield Pro</p>
        </div>
        
        <div className="header-actions">
          <div className="search-container">
            <input 
              type="text" 
              placeholder="Search funds..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="search-input"
            />
          </div>
          <button 
            onClick={callIsAvailable} 
            className="status-btn"
          >
            Check Status
          </button>
          <button 
            onClick={handleCreateClick} 
            className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
          >
            + New Fund
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      <div className="dashboard-grid">
        <div className="stats-panel">
          <h3>Fund Statistics</h3>
          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-value">{stats.totalFunds}</div>
              <div className="stat-label">Total Funds</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">${stats.totalValue.toLocaleString()}</div>
              <div className="stat-label">Total Value</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{stats.avgReturn.toFixed(1)}%</div>
              <div className="stat-label">Avg Return</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{stats.activeFunds}</div>
              <div className="stat-label">Active</div>
            </div>
          </div>
        </div>
        
        <div className="flow-panel">
          <h3>FHE Workflow</h3>
          <div className="flow-steps">
            <div className="flow-step">
              <div className="step-number">1</div>
              <div className="step-content">
                <h4>Encrypt Weights</h4>
                <p>Asset weights encrypted with FHE</p>
              </div>
            </div>
            <div className="flow-arrow">→</div>
            <div className="flow-step">
              <div className="step-number">2</div>
              <div className="step-content">
                <h4>On-chain Storage</h4>
                <p>Encrypted data stored on blockchain</p>
              </div>
            </div>
            <div className="flow-arrow">→</div>
            <div className="flow-step">
              <div className="step-number">3</div>
              <div className="step-content">
                <h4>Private Rebalancing</h4>
                <p>FHE computations on encrypted data</p>
              </div>
            </div>
            <div className="flow-arrow">→</div>
            <div className="flow-step">
              <div className="step-number">4</div>
              <div className="step-content">
                <h4>Verified Disclosure</h4>
                <p>Selective decryption with proofs</p>
              </div>
            </div>
          </div>
        </div>
        
        <div className="chart-panel">
          <h3>Performance Chart</h3>
          <div className="chart-placeholder">
            <div className="chart-bar" style={{ height: '80%' }}>
              <div className="bar-label">Q1</div>
            </div>
            <div className="chart-bar" style={{ height: '65%' }}>
              <div className="bar-label">Q2</div>
            </div>
            <div className="chart-bar" style={{ height: '90%' }}>
              <div className="bar-label">Q3</div>
            </div>
            <div className="chart-bar" style={{ height: '75%' }}>
              <div className="bar-label">Q4</div>
            </div>
          </div>
        </div>
        
        <div className="process-panel">
          <h3>Rebalancing Process</h3>
          <div className="process-flow">
            <div className="process-step">
              <div className="step-icon">🔍</div>
              <div className="step-text">Analyze Market</div>
            </div>
            <div className="process-arrow">↓</div>
            <div className="process-step">
              <div className="step-icon">🔐</div>
              <div className="step-text">Encrypt Adjustments</div>
            </div>
            <div className="process-arrow">↓</div>
            <div className="process-step">
              <div className="step-icon">⚡</div>
              <div className="step-text">Execute with FHE</div>
            </div>
            <div className="process-arrow">↓</div>
            <div className="process-step">
              <div className="step-icon">📊</div>
              <div className="step-text">Verify Returns</div>
            </div>
          </div>
        </div>
      </div>
      
      <div className="funds-section">
        <div className="section-header">
          <h2>Encrypted Funds</h2>
          <div className="header-actions">
            <button 
              onClick={loadData} 
              className="refresh-btn" 
              disabled={isRefreshing}
            >
              {isRefreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>
        
        <div className="funds-list">
          {filteredFunds.length === 0 ? (
            <div className="no-funds">
              <p>No encrypted funds found</p>
              <button 
                className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
                onClick={handleCreateClick}
              >
                {!isConnected ? "Connect to Create" : "Create First Fund"}
              </button>
            </div>
          ) : filteredFunds.map((fund, index) => (
            <div 
              className={`fund-item ${selectedFund?.id === fund.id ? "selected" : ""} ${fund.isVerified ? "verified" : ""}`} 
              key={index}
              onClick={() => setSelectedFund(fund)}
            >
              <div className="fund-header">
                <div className="fund-title">{fund.name}</div>
                <div className={`fund-status ${fund.isVerified ? "verified" : "encrypted"}`}>
                  {fund.isVerified ? "✅ Verified" : "🔐 Encrypted"}
                </div>
              </div>
              <div className="fund-description">{fund.description}</div>
              <div className="fund-meta">
                <span>Return: {fund.publicValue1}%</span>
                <span>Value: ${fund.publicValue2}</span>
                <span>Created: {new Date(fund.timestamp * 1000).toLocaleDateString()}</span>
              </div>
              <div className="fund-creator">Manager: {fund.creator.substring(0, 6)}...{fund.creator.substring(38)}</div>
            </div>
          ))}
        </div>
      </div>
      
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>New Encrypted Fund</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="fhe-notice">
                <strong>FHE Encryption</strong>
                <p>Fund weights encrypted with FHE (Integer only)</p>
              </div>
              
              <div className="form-group">
                <label>Fund Name *</label>
                <input 
                  type="text" 
                  value={newFundData.name} 
                  onChange={(e) => setNewFundData({...newFundData, name: e.target.value})} 
                  placeholder="Enter fund name..." 
                />
              </div>
              
              <div className="form-group">
                <label>Weight Value (Integer) *</label>
                <input 
                  type="number" 
                  value={newFundData.weight} 
                  onChange={(e) => setNewFundData({...newFundData, weight: e.target.value})} 
                  placeholder="Enter weight value..." 
                  step="1"
                  min="0"
                />
                <div className="data-label">FHE Encrypted Integer</div>
              </div>
              
              <div className="form-group">
                <label>Description *</label>
                <textarea 
                  value={newFundData.description} 
                  onChange={(e) => setNewFundData({...newFundData, description: e.target.value})} 
                  placeholder="Enter fund description..." 
                />
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createFund} 
                disabled={creatingFund || isEncrypting || !newFundData.name || !newFundData.weight || !newFundData.description} 
                className="submit-btn"
              >
                {creatingFund || isEncrypting ? "Encrypting..." : "Create Fund"}
              </button>
            </div>
          </div>
        </div>
      )}
      
      {selectedFund && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>Fund Details</h2>
              <button onClick={() => { 
                setSelectedFund(null); 
                setDecryptedValue(null); 
              }} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="fund-info">
                <div className="info-row">
                  <span>Fund Name:</span>
                  <strong>{selectedFund.name}</strong>
                </div>
                <div className="info-row">
                  <span>Manager:</span>
                  <strong>{selectedFund.creator.substring(0, 6)}...{selectedFund.creator.substring(38)}</strong>
                </div>
                <div className="info-row">
                  <span>Created:</span>
                  <strong>{new Date(selectedFund.timestamp * 1000).toLocaleDateString()}</strong>
                </div>
                <div className="info-row">
                  <span>Public Return:</span>
                  <strong>{selectedFund.publicValue1}%</strong>
                </div>
                <div className="info-row">
                  <span>Public Value:</span>
                  <strong>${selectedFund.publicValue2}</strong>
                </div>
              </div>
              
              <div className="data-section">
                <h3>Encrypted Weight Data</h3>
                
                <div className="data-row">
                  <div className="data-label">Weight Value:</div>
                  <div className="data-value">
                    {selectedFund.isVerified && selectedFund.decryptedValue ? 
                      `${selectedFund.decryptedValue} (Verified)` : 
                      decryptedValue !== null ? 
                      `${decryptedValue} (Decrypted)` : 
                      "🔒 FHE Encrypted"
                    }
                  </div>
                  {!isConnected ? (
                    <button 
                      className="decrypt-btn disabled"
                      title="Connect wallet to decrypt"
                    >
                      🔐 Connect to Decrypt
                    </button>
                  ) : !isInitialized ? (
                    <button 
                      className="decrypt-btn disabled"
                      title="FHEVM initializing..."
                    >
                      ⏳ Initializing...
                    </button>
                  ) : (
                    <button 
                      className={`decrypt-btn ${(selectedFund.isVerified || decryptedValue !== null) ? 'decrypted' : ''}`}
                      onClick={async () => {
                        if (decryptedValue !== null) {
                          setDecryptedValue(null);
                        } else {
                          const result = await handleDecryptClick(selectedFund.encryptedValueHandle);
                          if (result !== null) {
                            setDecryptedValue(result);
                          }
                        }
                      }} 
                      disabled={isDecrypting || fheIsDecrypting}
                    >
                      {isDecrypting || fheIsDecrypting ? "Decrypting..." :
                       selectedFund.isVerified ? "✅ Verified" :
                       decryptedValue !== null ? "🔄 Re-decrypt" : "🔓 Decrypt"}
                    </button>
                  )}
                </div>
                
                <div className="fhe-info">
                  <div className="fhe-icon">🔐</div>
                  <div>
                    <strong>FHE Protected Weight</strong>
                    <p>Asset weights encrypted on-chain. Decrypt to verify actual allocation.</p>
                  </div>
                </div>
              </div>
              
              <div className="description-section">
                <h3>Description</h3>
                <p>{selectedFund.description}</p>
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => { 
                setSelectedFund(null); 
                setDecryptedValue(null); 
              }} className="close-btn">Close</button>
            </div>
          </div>
        </div>
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;