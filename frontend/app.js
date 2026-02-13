const CROWDFUND_ADDRESS = "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";
const TOKEN_ADDRESS = "0x5FbDB2315678afecb367f032d93F642f64180aa3";

const CROWDFUND_ABI = [
  "function campaigns(uint256) view returns (string title, uint256 goalWei, uint256 deadline, address creator, uint256 totalRaised, bool finalized)",
  "function campaignsCount() view returns (uint256)",
  "function createCampaign(string title, uint256 goalWei, uint256 durationSeconds)",
  "function contribute(uint256 id) payable",
  "function finalizeCampaign(uint256 id)"
];

const TOKEN_ABI = ["function balanceOf(address) view returns (uint256)"];

let provider, signer, userAddress, crowdfund, token;

// UI
const addrEl = document.getElementById("addr");
const netEl = document.getElementById("net");
const ethBalEl = document.getElementById("ethBal");
const sstBalEl = document.getElementById("sstBal");

const connectBtn = document.getElementById("connectBtn");
const refreshBtn = document.getElementById("refreshBtn");
const createBtn = document.getElementById("createBtn");
const clearBtn = document.getElementById("clearBtn");

const titleInp = document.getElementById("title");
const goalInp = document.getElementById("goal");
const durInp = document.getElementById("duration");

const campaignsEl = document.getElementById("campaigns");
const searchInp = document.getElementById("search");

const netPill = document.getElementById("netPill");
const netText = document.getElementById("netText");

const toast = document.getElementById("toast");
const toastTitle = document.getElementById("toastTitle");
const toastMsg = document.getElementById("toastMsg");
const toastClose = document.getElementById("toastClose");

let campaignsCache = [];

function showToast(title, msg) {
  toastTitle.textContent = title;
  toastMsg.textContent = msg;
  toast.classList.add("show");
}

function hideToast() {
  toast.classList.remove("show");
}

toastClose.onclick = hideToast;

function setNetPill(state, text) {
  // state: "good" | "warn" | "bad"
  netPill.classList.remove("good", "warn", "bad");
  if (state) netPill.classList.add(state);
  netText.textContent = text;
}

function mustHaveMetaMask() {
  if (!window.ethereum) throw new Error("MetaMask not found. Install the extension.");
}

function shortAddr(a) {
  if (!a || a.length < 10) return a || "—";
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

async function updateNetwork() {
  const net = await provider.getNetwork();
  const chainId = Number(net.chainId);

  const ok = chainId === 31337;
  netEl.textContent = `${net.name} (chainId=${chainId})`;
  setNetPill(ok ? "good" : "bad", ok ? "Hardhat Local ✅" : `Wrong network ❌ (need 31337)`);
}

async function updateBalances() {
  const ethBal = await provider.getBalance(userAddress);
  ethBalEl.textContent = `${Number(ethers.formatEther(ethBal)).toFixed(4)} ETH`;

  const sstBal = await token.balanceOf(userAddress);
  sstBalEl.textContent = `${Number(ethers.formatUnits(sstBal, 18)).toFixed(2)} SST`;
}

function badgeFor(c, nowSec) {
  const ended = Number(c.deadline) <= nowSec;
  if (c.finalized) return { cls: "good", text: "Finalized" };
  if (ended) return { cls: "warn", text: "Ended (not finalized)" };
  return { cls: "good", text: "Active" };
}

function fmtEth(wei) {
  return `${Number(ethers.formatEther(wei)).toFixed(4)} ETH`;
}

function fmtDate(ts) {
  return new Date(Number(ts) * 1000).toLocaleString();
}

function safeNumber(str, fallback = 0) {
  const n = Number(str);
  return Number.isFinite(n) ? n : fallback;
}

function renderCampaigns() {
  const now = Math.floor(Date.now() / 1000);
  const q = (searchInp.value || "").trim().toLowerCase();

  const items = campaignsCache.filter(c => (c.title || "").toLowerCase().includes(q));

  if (items.length === 0) {
    campaignsEl.innerHTML = `
      <div class="camp">
        <div class="muted">No campaigns yet. Create the first startup campaign.</div>
      </div>`;
    return;
  }

  campaignsEl.innerHTML = "";

  for (const c of items) {
    const ended = Number(c.deadline) <= now;
    const goalReached = (c.totalRaised >= c.goalWei);
    const isCreator = (userAddress && c.creator.toLowerCase() === userAddress.toLowerCase());

    const b = badgeFor(c, now);

    const div = document.createElement("div");
    div.className = "camp";
    div.innerHTML = `
      <div class="camp-top">
        <div style="min-width:0;">
          <p class="camp-title">#${c.id} — ${c.title}</p>
          <p class="camp-sub mono">Creator: ${c.creator}</p>
        </div>
        <span class="badge ${b.cls}">${b.text}</span>
      </div>

      <div class="camp-grid">
        <div class="mini">
          <div class="k">Goal</div>
          <div class="v">${fmtEth(c.goalWei)}</div>
        </div>
        <div class="mini">
          <div class="k">Raised</div>
          <div class="v">${fmtEth(c.totalRaised)}</div>
        </div>
        <div class="mini">
          <div class="k">Deadline</div>
          <div class="v">${fmtDate(c.deadline)}</div>
        </div>
      </div>

      <div class="camp-actions">
        <input class="amount" id="amt-${c.id}" placeholder="Amount (ETH) e.g. 0.01" inputmode="decimal" />
        <button class="btn primary" id="contrib-${c.id}" ${ended || c.finalized ? "disabled" : ""}>💸 Contribute</button>
        <button class="btn" id="final-${c.id}" ${
          (!isCreator || c.finalized || !(ended || goalReached)) ? "disabled" : ""
        }>✅ Finalize</button>
      </div>

      <div class="helper">
        ${isCreator ? "You are the creator of this campaign." : "Only the creator can finalize this campaign."}
      </div>
    `;

    campaignsEl.appendChild(div);

    const contribBtn = div.querySelector(`#contrib-${c.id}`);
    const finalBtn = div.querySelector(`#final-${c.id}`);

    if (contribBtn) {
      contribBtn.onclick = async () => {
        try {
          const v = div.querySelector(`#amt-${c.id}`).value.trim();
          if (!v) throw new Error("Enter ETH amount");
          const value = ethers.parseEther(v);

          showToast("Contribution", "Sending transaction…");
          const tx = await crowdfund.contribute(c.id, { value });
          showToast("Contribution", `Pending:\n${tx.hash}`);
          await tx.wait();
          showToast("Contribution", `Success:\n${tx.hash}`);

          await refreshAll();
        } catch (e) {
          showToast("Error", e?.shortMessage || e?.message || String(e));
        }
      };
    }

    if (finalBtn) {
      finalBtn.onclick = async () => {
        try {
          showToast("Finalize", "Sending transaction…");
          const tx = await crowdfund.finalizeCampaign(c.id);
          showToast("Finalize", `Pending:\n${tx.hash}`);
          await tx.wait();
          showToast("Finalize", `Finalized:\n${tx.hash}`);

          await refreshAll();
        } catch (e) {
          showToast("Error", e?.shortMessage || e?.message || String(e));
        }
      };
    }
  }
}


async function loadCampaigns() {
  const count = await crowdfund.campaignsCount();
  const arr = [];

  for (let i = 0; i < Number(count); i++) {
    const c = await crowdfund.campaigns(i);
    arr.push({
      id: i,
      title: c.title,
      goalWei: c.goalWei,
      deadline: c.deadline,
      creator: c.creator,
      totalRaised: c.totalRaised,
      finalized: c.finalized
    });
  }

  campaignsCache = arr;
  renderCampaigns();
}

async function refreshAll() {
  await updateNetwork();
  await updateBalances();
  await loadCampaigns();
}

async function connect() {
  try {
    mustHaveMetaMask();

    provider = new ethers.BrowserProvider(window.ethereum);
    await window.ethereum.request({ method: "eth_requestAccounts" });

    signer = await provider.getSigner();
    userAddress = await signer.getAddress();

    addrEl.textContent = shortAddr(userAddress);

    crowdfund = new ethers.Contract(CROWDFUND_ADDRESS, CROWDFUND_ABI, signer);
    token = new ethers.Contract(TOKEN_ADDRESS, TOKEN_ABI, provider);

    createBtn.disabled = false;
    refreshBtn.disabled = false;

    await refreshAll();
    showToast("Connected", "Wallet connected successfully ✅");

    // Auto refresh on account/network change
    window.ethereum.on?.("accountsChanged", () => location.reload());
    window.ethereum.on?.("chainChanged", () => location.reload());
  } catch (e) {
    showToast("Error", e?.message || String(e));
  }
}

connectBtn.onclick = connect;

refreshBtn.onclick = async () => {
  try {
    await refreshAll();
    showToast("Refreshed", "Data updated ✅");
  } catch (e) {
    showToast("Error", e?.message || String(e));
  }
};

clearBtn.onclick = () => {
  titleInp.value = "";
  goalInp.value = "";
  durInp.value = "";
  titleInp.focus();
};

createBtn.onclick = async () => {
  try {
    const title = titleInp.value.trim();
    const goalEth = goalInp.value.trim();
    const durationMin = durInp.value.trim();

    if (!title || !goalEth || !durationMin) throw new Error("Fill all fields");

    const goalWei = ethers.parseEther(goalEth);
    const minutes = safeNumber(durationMin);
    if (minutes <= 0) throw new Error("Duration must be > 0 minutes");
    const durationSeconds = BigInt(Math.floor(minutes * 60));

    showToast("Create campaign", "Sending transaction…");
    const tx = await crowdfund.createCampaign(title, goalWei, durationSeconds);
    showToast("Create campaign", `Pending:\n${tx.hash}`);
    await tx.wait();
    showToast("Create campaign", `Created:\n${tx.hash}`);

    await loadCampaigns();
  } catch (e) {
    showToast("Error", e?.shortMessage || e?.message || String(e));
  }
};

searchInp.addEventListener("input", renderCampaigns);

// Initial state
setNetPill(null, "Not connected");
