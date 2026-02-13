// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IStudentSupportToken {
    function mint(address to, uint256 amount) external;
}

contract StudentCrowdfund {
    struct Campaign {
        string title;
        uint256 goalWei;
        uint256 deadline;
        address creator;
        uint256 totalRaised;
        bool finalized;
        bool withdrawn;
        bool paidOut;
    }

    Campaign[] public campaigns;
    mapping(uint256 => mapping(address => uint256)) public contributions;

    IStudentSupportToken public rewardToken;

    // 1 ETH -> 100 SST (18 decimals)
    uint256 public constant TOKENS_PER_ETH = 100;

    event CampaignCreated(uint256 indexed id, address indexed creator, string title, uint256 goalWei, uint256 deadline);
    event Contributed(uint256 indexed id, address indexed contributor, uint256 amountWei, uint256 mintedTokens);
    event Finalized(uint256 indexed id, bool success, uint256 totalRaised);

    constructor(address tokenAddress) {
        rewardToken = IStudentSupportToken(tokenAddress);
    }

    function campaignsCount() external view returns (uint256) {
        return campaigns.length;
    }

    function createCampaign(string calldata title, uint256 goalWei, uint256 durationSeconds) external {
        require(bytes(title).length > 0, "Title required");
        require(goalWei > 0, "Goal must be > 0");
        require(durationSeconds > 0, "Duration must be > 0");

        uint256 deadline = block.timestamp + durationSeconds;

        campaigns.push(Campaign({
            title: title,
            goalWei: goalWei,
            deadline: deadline,
            creator: msg.sender,
            totalRaised: 0,
            finalized: false,
            withdrawn: false,
            paidOut: false
        }));

        uint256 id = campaigns.length - 1;
        emit CampaignCreated(id, msg.sender, title, goalWei, deadline);
    }

    function contribute(uint256 id) external payable {
        require(id < campaigns.length, "Invalid campaign");
        Campaign storage c = campaigns[id];

        require(block.timestamp < c.deadline, "Campaign ended");
        require(!c.finalized, "Already finalized");
        require(msg.value > 0, "Send ETH");

        c.totalRaised += msg.value;
        contributions[id][msg.sender] += msg.value;

        uint256 mintedTokens = msg.value * TOKENS_PER_ETH; // wei * 100 => 1 ETH -> 100 SST
        rewardToken.mint(msg.sender, mintedTokens);

        emit Contributed(id, msg.sender, msg.value, mintedTokens);
    }

    function finalizeCampaign(uint256 id) external {
    require(id < campaigns.length, "Invalid campaign");
    Campaign storage c = campaigns[id];

    require(msg.sender == c.creator, "Only creator can finalize");
    require(!c.finalized, "Already finalized");

    // finalize allowed when deadline passed OR goal reached
    require(
        block.timestamp >= c.deadline || c.totalRaised >= c.goalWei,
        "Not ended yet / goal not reached"
    );

    c.finalized = true;

    bool success = c.totalRaised >= c.goalWei;

    if (success && !c.paidOut) {
        c.paidOut = true;

        (bool ok, ) = c.creator.call{value: c.totalRaised}("");
        require(ok, "Payout failed");
    }

    emit Finalized(id, success, c.totalRaised);
    }

    function withdrawToCreator(uint256 id) external {
        require(id < campaigns.length, "Invalid campaign");
        Campaign storage c = campaigns[id];

        require(msg.sender == c.creator, "Only creator");
        require(c.finalized, "Not finalized");
        require(c.totalRaised >= c.goalWei, "Goal not reached");
        require(!c.withdrawn, "Already withdrawn");

        c.withdrawn = true;

        (bool ok, ) = c.creator.call{value: c.totalRaised}("");
        require(ok, "Transfer failed");
    }
    function refund(uint256 id) external {
        require(id < campaigns.length, "Invalid campaign");
        Campaign storage c = campaigns[id];

        require(c.finalized, "Not finalized");
        require(c.totalRaised < c.goalWei, "Goal reached (no refunds)");

        uint256 amount = contributions[id][msg.sender];
        require(amount > 0, "Nothing to refund");

        contributions[id][msg.sender] = 0;

        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "Refund failed");
    }

}
