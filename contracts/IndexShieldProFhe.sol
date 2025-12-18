pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract IndexShieldProFhe is ZamaEthereumConfig {
    
    struct FundData {
        string fundName;                    
        euint32 encryptedAllocation;        
        uint256 publicValue1;          
        uint256 publicValue2;          
        string description;            
        address creator;               
        uint256 timestamp;             
        uint32 decryptedAllocation; 
        bool isVerified; 
    }
    

    mapping(string => FundData) public fundData;
    
    string[] public fundIds;
    
    event FundDataCreated(string indexed fundId, address indexed creator);
    event DecryptionVerified(string indexed fundId, uint32 decryptedAllocation);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createFundData(
        string calldata fundId,
        string calldata fundName,
        externalEuint32 encryptedAllocation,
        bytes calldata inputProof,
        uint256 publicValue1,
        uint256 publicValue2,
        string calldata description
    ) external {
        require(bytes(fundData[fundId].fundName).length == 0, "Fund data already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedAllocation, inputProof)), "Invalid encrypted input");
        
        fundData[fundId] = FundData({
            fundName: fundName,
            encryptedAllocation: FHE.fromExternal(encryptedAllocation, inputProof),
            publicValue1: publicValue1,
            publicValue2: publicValue2,
            description: description,
            creator: msg.sender,
            timestamp: block.timestamp,
            decryptedAllocation: 0,
            isVerified: false
        });
        
        FHE.allowThis(fundData[fundId].encryptedAllocation);
        
        FHE.makePubliclyDecryptable(fundData[fundId].encryptedAllocation);
        
        fundIds.push(fundId);
        
        emit FundDataCreated(fundId, msg.sender);
    }
    
    function verifyDecryption(
        string calldata fundId, 
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        require(bytes(fundData[fundId].fundName).length > 0, "Fund data does not exist");
        require(!fundData[fundId].isVerified, "Data already verified");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(fundData[fundId].encryptedAllocation);
        
        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);
        
        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));
        
        fundData[fundId].decryptedAllocation = decodedValue;
        fundData[fundId].isVerified = true;
        
        emit DecryptionVerified(fundId, decodedValue);
    }
    
    function getEncryptedAllocation(string calldata fundId) external view returns (euint32) {
        require(bytes(fundData[fundId].fundName).length > 0, "Fund data does not exist");
        return fundData[fundId].encryptedAllocation;
    }
    
    function getFundData(string calldata fundId) external view returns (
        string memory fundName,
        uint256 publicValue1,
        uint256 publicValue2,
        string memory description,
        address creator,
        uint256 timestamp,
        bool isVerified,
        uint32 decryptedAllocation
    ) {
        require(bytes(fundData[fundId].fundName).length > 0, "Fund data does not exist");
        FundData storage data = fundData[fundId];
        
        return (
            data.fundName,
            data.publicValue1,
            data.publicValue2,
            data.description,
            data.creator,
            data.timestamp,
            data.isVerified,
            data.decryptedAllocation
        );
    }
    
    function getAllFundIds() external view returns (string[] memory) {
        return fundIds;
    }
    
    function isAvailable() public pure returns (bool) {
        return true;
    }
}