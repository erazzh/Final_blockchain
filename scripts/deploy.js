const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deployer:", deployer.address);

  const Token = await hre.ethers.getContractFactory("StudentSupportToken");
  const token = await Token.deploy();
  await token.waitForDeployment();
  const tokenAddr = await token.getAddress();
  console.log("Token:", tokenAddr);

  const Crowdfund = await hre.ethers.getContractFactory("StudentCrowdfund");
  const crowdfund = await Crowdfund.deploy(tokenAddr);
  await crowdfund.waitForDeployment();
  const crowdAddr = await crowdfund.getAddress();
  console.log("Crowdfund:", crowdAddr);

  const tx = await token.setMinter(crowdAddr);
  await tx.wait();
  console.log("Minter set to:", crowdAddr);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
