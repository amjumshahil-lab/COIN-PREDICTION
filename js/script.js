/* ========================================
   COIN PREDICTION — Supabase Auth + Wallet
   ======================================== */

/* Google OAuth returns users to the published GitHub Pages site.
   The Google -> Supabase callback URL is configured in Supabase and Google Cloud.
*/
const GOOGLE_REDIRECT_URI = 'https://amjumshahil-lab.github.io/COIN-PREDICTION/';

function getGoogleRedirectUri() {
  return GOOGLE_REDIRECT_URI;
}

// ---------- Auth ----------
let currentUser = null;

// Show the reason when Google sends the user back without signing them in.
// Read it now, before Supabase cleans up the address bar.
const authReturnError =
  new URLSearchParams(window.location.hash.slice(1)).get('error_description') ||
  new URLSearchParams(window.location.search).get('error_description');

async function initAuth() {
  const { data, error } = await supabase.auth.getSession();
  if (error) console.error('Session error:', error);
  currentUser = data?.session?.user || null;
  updateAuthUI();

  if (authReturnError) {
    history.replaceState(null, '', window.location.pathname);
    alert('Google sign-in failed: ' + authReturnError);
  }

  supabase.auth.onAuthStateChange((event, session) => {
    const before = currentUser?.id;
    currentUser = session ? session.user : null;
    updateAuthUI();
    // Signed in or out (also from another tab): reload so balance and history match.
    if (event !== 'INITIAL_SESSION' && before !== currentUser?.id) {
      setTimeout(() => window.location.reload(), 0);
    }
  });
}

function updateAuthUI() {
  const navActions = document.querySelector('.nav-actions');
  if (!navActions) return;

  // Remove old buttons if any
  const oldBtns = navActions.querySelectorAll('.auth-btn');
  oldBtns.forEach(b => b.remove());

  if (currentUser) {
    // Logged in: show user email + Logout, hide Login/Register
    const userBtn = document.createElement('button');
    userBtn.type = 'button';
    userBtn.className = 'nav-btn auth-btn';
    userBtn.textContent = currentUser.email ? currentUser.email + ' (Switch account)' : 'Account';
    userBtn.title = 'Tap to sign out and switch account';
    userBtn.style.background = 'var(--surface-elev)';
    userBtn.style.color = 'var(--text)';
    userBtn.style.border = '1px solid var(--border)';
    userBtn.style.borderRadius = '8px';
    userBtn.style.padding = '8px 16px';
    userBtn.style.fontSize = '0.85rem';
    userBtn.style.fontWeight = '500';
    userBtn.onclick = signOut;

    const sep = document.createTextNode('  ');

    navActions.appendChild(sep);
    navActions.appendChild(userBtn);

    // Hide original Login/Register links
    const links = navActions.querySelectorAll('a.nav-btn');
    links.forEach(l => l.style.display = 'none');
  } else {
    // Logged out: Login + Register both go directly to Google OAuth
    const links = navActions.querySelectorAll('a.nav-btn');
    links.forEach(l => {
      l.style.display = '';
      l.onclick = (e) => {
        e.preventDefault();
        signInWithGoogle();
      };
    });
  }
}

async function signInWithGoogle() {
  // Check if we have a real Supabase client initialized
  if (window.supabase && window.supabase.auth && window.supabase.auth.signInWithOAuth) {
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getGoogleRedirectUri(),
          queryParams: { prompt: 'select_account' }
        }
      });
      if (error) alert(error.message);
    } catch (err) {
      alert('Authentication error: ' + err.message);
    }
  } else {
    alert('Supabase client not initialized. Please ensure the Supabase CDN script is loaded.');
  }
}

async function signOut() {
  if (!confirm('Are you sure you want to sign out?')) return;
  const { error } = await supabase.auth.signOut();
  if (error) { alert('Could not sign out: ' + error.message); return; }
  currentUser = null;
  updateAuthUI();
  window.location.href = 'index.html';
}

// ---------- Wallet / Balance ----------
let balance = 0;

const fmt = (n) => new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(n);

// ---------- Wallet limits (shared by wallet.html + admin.html) ----------
// Admin edits these on the admin page; wallet.html reads the same values.
const WALLET_LIMITS_KEY = "cp_wallet_limits";

const DEFAULT_WALLET_LIMITS = {
  minDeposit: 10,
  maxDeposit: 50000,
  minWithdraw: 100,
  maxWithdraw: 25000,
  maxWithdrawPerWeek: 50000,
  currentWeekWithdrawn: 12500,
};

function loadWalletLimits() {
  const limits = { ...DEFAULT_WALLET_LIMITS };
  try {
    const raw = localStorage.getItem(WALLET_LIMITS_KEY);
    if (!raw) return limits;
    const saved = JSON.parse(raw) || {};
    Object.keys(DEFAULT_WALLET_LIMITS).forEach((key) => {
      const value = Number(saved[key]);
      if (Number.isFinite(value) && value >= 0) limits[key] = value;
    });
  } catch (err) {
    // Corrupt/unavailable storage — fall back to defaults.
  }
  return limits;
}

function saveWalletLimits(limits) {
  try {
    localStorage.setItem(WALLET_LIMITS_KEY, JSON.stringify(limits));
    return true;
  } catch (err) {
    return false;
  }
}

async function updateBalance() {
  const els = document.querySelectorAll("#balanceValue, #availBalance, #tradingBalanceValue");
  if (els.length === 0) return;

  balance = 0;
  if (currentUser && supabase && supabase.from) {
    const { data, error } = await supabase
      .from('profiles')
      .select('balance')
      .eq('id', currentUser.id)
      .single();
    if (error) console.error('Balance load error:', error);
    else balance = Number(data.balance) || 0;
  }

  els.forEach((el) => {
    el.textContent = currentUser ? fmt(balance) : 'Sign in to view';
  });
}

// ---------- Require login ----------
function requireLogin() {
  if (currentUser) return true;
  if (confirm('Please sign in with Google first. Sign in now?')) signInWithGoogle();
  return false;
}

// ---------- Page load ----------
document.addEventListener("DOMContentLoaded", async () => {
  // Current file name, e.g. "wallet.html" (used for page-specific setup below).
  const page = window.location.pathname.split("/").pop() || "index.html";

  await initAuth();
  await updateBalance();

  // Read the user's active block. The database RPCs also enforce this server-side.
  let currentUserBlock = null;
  async function refreshWalletBlock() {
    if (!window.supabase?.rpc) return null;
    const { data, error } = await supabase.rpc('get_my_active_block');
    if (error) { console.error('Wallet block status:', error); return null; }
    currentUserBlock = Array.isArray(data) ? data[0] : data;
    if (currentUserBlock && currentUserBlock.is_blocked === false) currentUserBlock = null;
    const notice = document.getElementById('walletBlockedNotice');
    if (notice) {
      notice.classList.toggle('hidden', !currentUserBlock);
      if (currentUserBlock) {
        document.getElementById('walletBlockReason').textContent = 'Reason: ' + currentUserBlock.reason;
        const expiry = new Date(currentUserBlock.expires_at);
        const days = Math.max(0, Math.ceil((expiry.getTime() - Date.now()) / 86400000));
        document.getElementById('walletBlockDays').textContent = `Time remaining: ${days} day(s). Expires: ${expiry.toLocaleString()}`;
      }
    }
    ['addMoneyBtn','withdrawMoneyBtn'].forEach(id => {
      const b = document.getElementById(id);
      if (b) { b.disabled = !!currentUserBlock; b.title = currentUserBlock ? 'Wallet is blocked' : ''; }
    });
    return currentUserBlock;
  }
  await refreshWalletBlock();

  // --- Add money ---
  const addModal = document.getElementById("addModal");
  const addBtn = document.getElementById("addMoneyBtn");
  const closeAdd = document.getElementById("closeAddModal");
  const cancelAdd = document.getElementById("cancelAdd");
  const addForm = document.getElementById("addForm");

  function openAdd() { if (addModal) addModal.classList.add("open"); }
  function closeAddModal() { if (addModal) addModal.classList.remove("open"); }

  // Always read deposit limits from the same Supabase row used by the admin panel.
  async function loadDepositLimits() {
    const { data, error } = await supabase
      .from('wallet_settings')
      .select('min_deposit, max_deposit')
      .eq('id', 1)
      .single();

    if (error || !data) {
      console.error('Deposit limits load error:', error);
      alert('Unable to load deposit limits. Please try again.');
      return null;
    }

    const min = Number(data.min_deposit);
    const max = Number(data.max_deposit);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min) {
      console.error('Invalid deposit limits returned by wallet_settings:', data);
      alert('Deposit limits are not configured correctly. Please contact support.');
      return null;
    }

    const amountInput = document.getElementById('addAmount');
    const hint = document.getElementById('depositLimitsHint');
    if (amountInput) {
      amountInput.min = String(min);
      amountInput.max = String(max);
    }
    if (hint) hint.textContent = `Minimum deposit: ₹${min} | Maximum deposit: ₹${max}`;
    return { min, max };
  }

  if (addBtn) addBtn.addEventListener("click", async (e) => {
    e.preventDefault();
    if (!requireLogin()) return;
    if (await refreshWalletBlock()) { alert('Your wallet is blocked. ' + currentUserBlock.reason); return; }
    const limits = await loadDepositLimits();
    if (!limits) return;
    openAdd();
  });
  if (closeAdd) closeAdd.addEventListener("click", closeAddModal);
  if (cancelAdd) cancelAdd.addEventListener("click", closeAddModal);

  if (addModal) {
    addModal.addEventListener("click", (e) => {
      if (e.target === addModal) closeAddModal();
    });
  }

  if (addForm) {
    addForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!requireLogin()) return;
      if (await refreshWalletBlock()) { alert('Your wallet is blocked.'); return; }
      const amt = Number(document.getElementById("addAmount").value);
      if (!Number.isFinite(amt) || amt <= 0) {
        alert('Please enter a valid deposit amount.');
        return;
      }

      // Re-fetch immediately before the transaction so changed admin limits apply.
      const limits = await loadDepositLimits();
      if (!limits) return;
      if (amt < limits.min) {
        alert(`Minimum deposit is ₹${limits.min}.`);
        return;
      }
      if (amt > limits.max) {
        alert(`Maximum deposit is ₹${limits.max}.`);
        return;
      }

      const { error } = await supabase.rpc('deposit_money', { p_amount: amt });
      if (error) {
        alert(error.message);
        return;
      }
      await updateBalance();
      await renderWalletHistory(document.getElementById('txList'));
      addForm.reset();
      closeAddModal();
    });
  }

  // --- Withdraw money ---
  const wdModal = document.getElementById("withdrawModal");
  const wdBtn = document.getElementById("withdrawMoneyBtn");
  const closeWd = document.getElementById("closeWithdrawModal");
  const cancelWd = document.getElementById("cancelWithdraw");
  const wdForm = document.getElementById("withdrawForm");

  function openWd() { if (wdModal) wdModal.classList.add("open"); }
  function closeWdModal() { if (wdModal) wdModal.classList.remove("open"); }

  if (wdBtn) wdBtn.addEventListener("click", async (e) => {

    e.preventDefault();

    if (!requireLogin()) return;
    if (await refreshWalletBlock()) { alert('Your wallet is blocked. ' + currentUserBlock.reason); return; }

    const { data, error } = await supabase
        .from('wallet_settings')
        .select('min_withdraw, max_withdraw, weekly_withdraw_limit')
        .eq('id', 1)
        .single();

    if (error) {
        alert('Unable to load withdrawal limits.');
        return;
    }

    const amountInput = document.getElementById("withdrawAmount");

    amountInput.min = data.min_withdraw;
    amountInput.max = data.max_withdraw;

    const hint = document.getElementById("withdrawLimitsHint");

    if (hint) {
        hint.textContent =
            `Minimum: ₹${data.min_withdraw} | Maximum: ₹${data.max_withdraw} | Weekly limit: ₹${data.weekly_withdraw_limit}`;
    }

    openWd();

});
  if (closeWd) closeWd.addEventListener("click", closeWdModal);
  if (cancelWd) cancelWd.addEventListener("click", closeWdModal);

  if (wdModal) {
    wdModal.addEventListener("click", (e) => {
      if (e.target === wdModal) closeWdModal();
    });
  }

  if (wdForm) {
    wdForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!requireLogin()) return;
      if (await refreshWalletBlock()) { alert('Your wallet is blocked.'); return; }
     const amt = parseFloat(
    document.getElementById("withdrawAmount").value
);

if (!Number.isFinite(amt) || amt <= 0) {
    alert("Please enter a valid withdrawal amount.");
    return;
}

const { data: limits, error: limitsError } = await supabase
    .from('wallet_settings')
    .select('min_withdraw, max_withdraw, weekly_withdraw_limit')
    .eq('id', 1)
    .single();

if (limitsError) {
    alert("Unable to verify withdrawal limits.");
    console.error(limitsError);
    return;
}

if (amt < Number(limits.min_withdraw)) {
    alert(`Minimum withdrawal is ₹${limits.min_withdraw}.`);
    return;
}

if (amt > Number(limits.max_withdraw)) {
    alert(`Maximum withdrawal is ₹${limits.max_withdraw}.`);
    return;
}

      const { error } = await supabase.rpc('withdraw_money', { p_amount: amt });
      if (error) {
        alert(error.message);
        return;
      }
      await updateBalance();
      await renderWalletHistory(document.getElementById('txList'));
      wdForm.reset();
      closeWdModal();
    });
  }

  // ---------- Coin tap → colour trading game ----------
  const coinGrid = document.getElementById('homeCoinGrid') || document.querySelector('.coin-grid');
  const coinDetailOverlay = document.getElementById('coinDetailOverlay');
  const closeCoinDetail = document.getElementById('closeCoinDetail');
  let activeTrade = null;
  let roundTimerInterval = null;
  let roundEndsAt = 0;
  let roundResult = null;
  let selectedBetColour = null;
  let gameHistory = [];
  let myBetHistory = [];
  let chartValues = [];
  let chartAnimationFrame = null;
  const MY_HISTORY_KEY = 'cp_colour_my_history_v1'; // legacy cache only
  const COLOURS = ['red', 'blue', 'green'];
  const colourNames = { red: 'Red', blue: 'Blue', green: 'Green' };
  const palette = { red: '#e53935', blue: '#2864e8', green: '#13a35b' };
  const directionForColour = { red: 'DOWN', blue: 'STABLE', green: 'UP' };
  const colourForDirection = { DOWN: 'red', STABLE: 'blue', UP: 'green' };
  // Authoritative round state and outcomes come from Supabase; browser time is display-only.
  let serverClockOffsetMs = 0;
  let serverRoundState = null;
  const DEFAULT_ROUND_MS = 45000;
  let activeCoinSettings = { restart_time: '00:00', starting_trade_no: 1, timer_seconds: 45, calculation_seconds: 0, min_bet: 10, max_bet: 1000 };
  function serverNow() { return Date.now() + serverClockOffsetMs; }
  const currentRound = () => Number(serverRoundState?.trade_no || 0);
  let roundRefreshInProgress = false;
  let liveBetRefreshInterval = null;
  let liveBetRefreshInProgress = false;

  // The database worker settles bets independently. Refresh the signed-in
  // user's bet rows and wallet so the screen reflects that settlement.
  async function refreshLiveBetData() {
    if (!activeTrade || !currentUser || liveBetRefreshInProgress) return;
    liveBetRefreshInProgress = true;
    try {
      await Promise.all([loadMyBetHistory(), updateBalance()]);
    } catch (err) {
      console.error('Live bet refresh error:', err);
    } finally {
      liveBetRefreshInProgress = false;
    }
  }

  function isCalculating() {
    if (!roundEndsAt || !serverRoundState) return true;
    const remainingMs = roundEndsAt - serverNow();
    return remainingMs <= Number(activeCoinSettings.calculation_seconds || 0) * 1000;
  }

  function updateRoundTimer() {
    const timerEl = document.getElementById('roundTimer');
    const remainingMs = roundEndsAt - serverNow();
    const remainingSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
    if (timerEl) {
      const minutes = Math.floor(remainingSeconds / 60);
      const seconds = remainingSeconds % 60;
      timerEl.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }

    const closed = !serverRoundState || remainingMs <= Number(activeCoinSettings.calculation_seconds || 0) * 1000;
    document.querySelectorAll('.colour-bet').forEach(button => {
      button.disabled = closed;
      button.setAttribute('aria-disabled', String(closed));
      button.classList.toggle('bet-closed', closed);
    });

    // Ask the server for the next authoritative round after this one ends.
    if (remainingMs <= 0 && activeTrade && !roundRefreshInProgress) {
      roundRefreshInProgress = true;
      setTimeout(async () => {
        try { await startNewRound(); }
        finally { roundRefreshInProgress = false; }
      }, 250);
    }
  }


  // Betting history and balance changes are stored in Supabase, not trusted to localStorage.
  async function loadMyBetHistory() {
    if (!currentUser) { myBetHistory = []; renderMyHistory(); return; }
    const { data, error } = await supabase.from('colour_bets')
      .select('id,trade_no,symbol,colour,amount,status,winning_colour,payout,placed_at')
      .eq('user_id', currentUser.id).order('placed_at', { ascending: false }).limit(100);
    if (error) { console.error('Bet history load error:', error); return; }
    myBetHistory = (data || []).map(row => ({
      id: row.id, tradeNo: String(row.trade_no), symbol: row.symbol,
      colour: row.colour, amount: Number(row.amount),
      result: row.status === 'won' ? 'Win' : row.status === 'lost' ? 'Loss' : 'Pending',
      winningColour: row.winning_colour, payout: Number(row.payout || 0), placedAt: row.placed_at
    }));
    renderMyHistory();
  }

  coinGrid?.addEventListener('click', (event) => {
    const card = event.target.closest('.coin-card');
    if (!card || card.dataset.locked === 'true') return;
    openCoinDetail({ id: card.dataset.coinId || '', name: card.dataset.coin || '', symbol: card.dataset.symbol || '', logo: card.dataset.logo || '' });
  });

  async function loadHomeCoins() {
    if (!coinGrid) return;
    const { data, error } = await supabase.from('coins')
      .select('id,name,symbol,logo_url,price,change,is_locked,is_hidden')
      .order('created_at', { ascending: true });
    if (error) {
      console.error('Home coins load error:', error);
      coinGrid.innerHTML = '<p class="text-muted">Unable to load coins. Check the coins table setup in Supabase.</p>';
      return;
    }
    coinGrid.innerHTML = '';
    (data || []).filter(coin => !coin.is_hidden).forEach(coin => {
      const card = document.createElement('article');
      card.className = 'coin-card' + (coin.is_locked ? ' coin-card-locked' : '');
      card.dataset.coinId = coin.id; card.dataset.coin = coin.name; card.dataset.symbol = coin.symbol;
      card.dataset.logo = coin.logo_url || '';
      card.dataset.locked = String(!!coin.is_locked);
      const logo = document.createElement('div'); logo.className = 'coin-logo';
      const img = document.createElement('img'); img.src = coin.logo_url || ''; img.alt = coin.symbol;
      img.onerror = () => { img.style.display = 'none'; };
      logo.appendChild(img);
      const details = document.createElement('div'); details.className = 'coin-details';
      const symbol = document.createElement('span'); symbol.className = 'coin-tag'; symbol.textContent = coin.symbol;
      const name = document.createElement('span'); name.className = 'coin-name'; name.textContent = coin.name;
      details.append(symbol, name); card.append(logo, details);
      if (coin.is_locked) { const locked = document.createElement('span'); locked.className = 'coin-lock-label'; locked.textContent = 'Locked'; card.appendChild(locked); }
      coinGrid.appendChild(card);
    });
    if (!data || data.filter(coin => !coin.is_hidden).length === 0) coinGrid.innerHTML = '<p class="text-muted">No coins available.</p>';
  }
  if (page === 'index.html' || page === '') loadHomeCoins();

  async function openCoinDetail(coin) {
    activeTrade = { id: coin.id, name: coin.name, symbol: coin.symbol, logo: coin.logo || '' };
    document.getElementById('tradingCoinName').textContent = coin.name || 'Coin';
    document.getElementById('tradingCoinSymbol').textContent = coin.symbol || '';
    const logo = document.getElementById('tradingCoinLogo');
    logo.src = coin.logo || '';
    logo.alt = coin.symbol || coin.name || 'Coin';
    logo.style.visibility = coin.logo ? 'visible' : 'hidden';
    coinDetailOverlay?.classList.remove('hidden');
    document.body.classList.add('trading-open');
    updateBalance();
    loadMyBetHistory();
    followLatest = true; // always open on the newest box
    activeCoinSettings = { restart_time: '00:00', starting_trade_no: 1, timer_seconds: 45, calculation_seconds: 0, min_bet: 10, max_bet: 1000 };
    if (liveBetRefreshInterval) clearInterval(liveBetRefreshInterval);
    await refreshLiveBetData();
    liveBetRefreshInterval = setInterval(refreshLiveBetData, 3000);
    await startNewRound();
  }

  // Swipeable step chart: up to CHART_LIMIT rounds, newest on the right.
  const CHART_LIMIT = 100;
  let chartView = null;
  let followLatest = true;

  function fitVisibleRows() {
    if (!chartView) return;
    const { chart, track, line, steps, blocks, blockWidth, maxRowHeight } = chartView;
    const height = chart.clientHeight;
    const last = steps.length - 1;

    // Fit the rows to the candles currently on screen, so older candles
    // keep their up/down steps instead of being flattened against an edge.
    const { startX } = chartView;
    const first = Math.max(0, Math.min(last, Math.floor((chart.scrollLeft - startX) / blockWidth)));
    const end = Math.max(first, Math.min(last, Math.ceil((chart.scrollLeft + chart.clientWidth - startX) / blockWidth) - 1));
    const levels = steps.slice(first, end + 1).map(step => step.level);
    const low = Math.min(...levels);
    const high = Math.max(...levels);
    const visibleRows = Math.max(7, high - low + 1);
    const maxLevel = high + Math.floor((visibleRows - (high - low + 1)) / 2);
    const latestLevel = steps[last].level;
    const rowHeight = Math.min(maxRowHeight, Math.max(1, (height - 24) / visibleRows));
    const offset = (height - visibleRows * rowHeight) / 2;
    const yOf = value => offset + (maxLevel - value) * rowHeight;

    // A candle fills exactly one row, so its corners touch its neighbours.
    blocks.forEach((block, index) => {
      block.style.top = yOf(steps[index].level) + 'px';
      block.style.height = rowHeight + 'px';
    });
    line.style.top = (yOf(latestLevel) + rowHeight / 2) + 'px';
    track.style.backgroundSize = `${blockWidth * 4}px ${rowHeight}px`;
    track.style.backgroundPosition = `10px ${offset}px`;
  }

  function showLatest(behavior = 'auto') {
    const chart = document.getElementById('tradingBlocks');
    followLatest = true;
    if (chart) chart.scrollTo({ left: chart.scrollWidth, behavior });
  }

  function drawTradingChart() {
    const chart = document.getElementById('tradingBlocks');
    if (!chart) return;

    // Remember which round is at the left edge, so a new result does not move the view.
    let keep = null;
    if (!followLatest && chartView) {
      const { steps, startX, blockWidth } = chartView;
      const index = Math.min(steps.length - 1, Math.max(0, Math.floor((chart.scrollLeft - startX) / blockWidth)));
      keep = { tradeNo: steps[index].tradeNo, shift: chart.scrollLeft - (startX + index * blockWidth) };
    }
    chart.replaceChildren();
    chartView = null;

    const width = chart.clientWidth;
    // Larger blocks make the chart easier to read on tablets and phones.
    // Horizontal scrolling is retained for the full 100-round history.
    const blockWidth = window.innerWidth >= 600 ? 28 : 22;
    const maxRowHeight = window.innerWidth >= 600 ? 52 : 40;

    // UP steps one row higher, DOWN one row lower, STABLE stays level.
    // gameHistory is already ordered oldest-to-newest, so keep that order
    // to place the earliest round on the left and the newest round on the right.
    let level = 0;
    const steps = gameHistory.slice(-CHART_LIMIT).map(row => {
      const direction = String(row.result || '').toUpperCase();
      if (direction === 'UP') level += 1;
      if (direction === 'DOWN') level -= 1;
      // Each candle connects to the previous candle: UP one full row higher,
      // DOWN one full row lower, and STABLE at the same level.
      return { direction, level, plotLevel: level, tradeNo: row.tradeNo };
    });
    if (!steps.length) return;

    const tail = width * 0.22;
    const trackWidth = Math.max(width, 10 + steps.length * blockWidth + tail);
    const startX = 10; // Begin the oldest visible candle at the left edge.
    const track = document.createElement('div');
    track.className = 'step-track';
    track.style.width = trackWidth + 'px';

    const colours = { UP: palette.green, DOWN: palette.red, STABLE: palette.blue };
    const blocks = steps.map((step, index) => {
      const block = document.createElement('div');
      block.className = 'step-block';
      block.style.left = (startX + index * blockWidth) + 'px';
      block.style.width = blockWidth + 'px';
      block.style.backgroundColor = colours[step.direction] || palette.blue;
      block.title = `${step.tradeNo} ${step.direction}`;
      track.appendChild(block);
      return block;
    });

    const line = document.createElement('div');
    line.className = 'step-level-line';
    line.style.left = (startX + steps.length * blockWidth + 6) + 'px';
    track.appendChild(line);
    chart.appendChild(track);
    chartView = { chart, track, line, steps, blocks, startX, blockWidth, maxRowHeight };

    const index = keep ? steps.findIndex(step => step.tradeNo === keep.tradeNo) : -1;
    if (followLatest) chart.scrollLeft = chart.scrollWidth;
    else chart.scrollLeft = index >= 0 ? startX + index * blockWidth + keep.shift : 0;
    fitVisibleRows();
  }

  document.getElementById('tradingBlocks')?.addEventListener('scroll', event => {
    const chart = event.currentTarget;
    followLatest = chart.scrollWidth - chart.clientWidth - chart.scrollLeft < 4;
    fitVisibleRows();
  }, { passive: true });
  document.getElementById('chartLatestBtn')?.addEventListener('click', () => showLatest('smooth'));
  // Settlement is performed exclusively by the database worker.
  async function startNewRound() {
    if (!activeTrade) return;
    if (roundTimerInterval) clearInterval(roundTimerInterval);
    const { data, error } = await supabase.rpc('get_coin_round_state', { p_symbol: activeTrade.symbol });
    if (error || !data) {
      console.error('Could not load server round state:', error);
      const timer = document.getElementById('roundTimer'); if (timer) timer.textContent = '--:--';
      document.querySelectorAll('.colour-bet').forEach(button => { button.disabled = true; button.setAttribute('aria-disabled', 'true'); });
      return;
    }
    serverRoundState = data;
    serverClockOffsetMs = new Date(data.server_now).getTime() - Date.now();
    activeCoinSettings = { ...activeCoinSettings, timer_seconds: Number(data.timer_seconds || 45), calculation_seconds: Number(data.calculation_seconds || 0), min_bet: Number(data.min_bet || 10), max_bet: Number(data.max_bet || 1000), starting_trade_no: Number(data.starting_trade_no || 1) };
    roundEndsAt = new Date(data.round_ends_at).getTime();
    gameHistory = (data.history || []).slice().sort((a, b) => Number(a.trade_no) - Number(b.trade_no)).map(row => ({ tradeNo: String(row.trade_no), colour: row.winning_colour, result: ({red:'DOWN',blue:'STABLE',green:'UP'})[row.winning_colour] || 'STABLE' }));
    const tradeNoEl = document.getElementById('detailTradeId');
    if (tradeNoEl) tradeNoEl.textContent = String(data.trade_no);
    renderGameHistory(); renderMyHistory(); drawTradingChart();
    roundTimerInterval = setInterval(updateRoundTimer, 500);
    updateRoundTimer();
  }

  function renderGameHistory() {
    const el = document.getElementById('gameHistoryRows'); if (!el) return;
    // Show the newest completed round first, while keeping gameHistory itself
    // oldest-to-newest for chart drawing and round calculations.
    el.innerHTML = gameHistory.length ? gameHistory.slice().reverse().map(row => {
      let direction = String(row.result || 'STABLE').trim().toUpperCase();
      if (direction === 'RED') direction = 'DOWN';
      if (direction === 'BLUE') direction = 'STABLE';
      if (direction === 'GREEN') direction = 'UP';
      if (!['UP', 'STABLE', 'DOWN'].includes(direction)) direction = 'STABLE';
      const colour = ({ DOWN: 'red', STABLE: 'blue', UP: 'green' })[direction];
      return `<div class="history-row game-history-row">
        <span>${safeText(row.tradeNo)}</span>
        <strong>${safeText(direction)}</strong>
        <span class="history-colour-cell"><i class="result-dot ${safeText(colour)}"></i><b>${safeText(colourNames[colour] || colour)}</b></span>
      </div>`;
    }).join('') : '<p class="history-empty">Waiting for the first result.</p>';
  }

  function renderMyHistory() {
    const el = document.getElementById('myHistoryRows'); if (!el) return;
    const mine = myBetHistory.filter(row => row.symbol === activeTrade?.symbol).slice(0, 100);
    el.innerHTML = mine.length ? mine.map(row => {
      const betColour = String(row.colour || 'blue').toLowerCase();
      const winningColour = String(row.winningColour || '').toLowerCase();
      const resultLabel = String(row.result || 'Pending');
      const stake = Number(row.amount || 0);
      // `payout` is the net amount credited by the server after service charge.
      // Losses show the stake lost; pending bets continue to show the stake.
      const isWin = resultLabel === 'Win';
      const isLoss = resultLabel === 'Loss';
      const displayedAmount = isWin ? Number(row.payout || 0) : stake;
      const amountText = `${isWin ? '+' : isLoss ? '-' : ''}₹${displayedAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const amountClass = isWin ? 'history-win' : isLoss ? 'history-loss' : '';
      return `<div class="history-row my-history-row">
        <span>${safeText(row.tradeNo)}</span>
        <span class="history-colour-cell"><i class="result-dot ${safeText(betColour)}"></i><b>${safeText(colourNames[betColour] || betColour)}</b></span>
        <span class="${amountClass}" title="${isWin ? 'Net amount credited after service charge' : isLoss ? 'Amount lost' : 'Stake placed'}">${amountText}</span>
        <span class="history-outcome"><strong class="${isWin ? 'history-win' : isLoss ? 'history-loss' : ''}">${safeText(resultLabel)}</strong>${winningColour ? `<i class="result-dot ${safeText(winningColour)}" title="Winning colour"></i>` : ''}</span>
      </div>`;
    }).join('') : '<p class="history-empty">No bets placed yet.</p>';
  }

  const betModal = document.getElementById('betAmountModal');
  function closeBetModal() {
    betModal?.classList.add('hidden');
    const error = document.getElementById('betModalError');
    if (error) error.textContent = '';
  }

  document.querySelectorAll('.colour-bet').forEach(btn => btn.addEventListener('click', () => {
    if (!activeTrade) return;
    if (serverNow() >= roundEndsAt || isCalculating()) return;
    selectedBetColour = btn.dataset.colour;
    document.getElementById('selectedBetColour').textContent = colourNames[selectedBetColour].toUpperCase();
    document.getElementById('selectedBetColour').style.color = palette[selectedBetColour];
    document.getElementById('betAmountInput').value = String(activeCoinSettings.min_bet || 10);
    document.getElementById('betAmountInput').min = String(activeCoinSettings.min_bet || 10);
    document.getElementById('betAmountInput').max = String(activeCoinSettings.max_bet || 1000);
    document.getElementById('betModalError').textContent = '';
    betModal?.classList.remove('hidden');
  }));

  document.getElementById('confirmBetButton')?.addEventListener('click', async () => {
    const button = document.getElementById('confirmBetButton');
    const amount = Number(document.getElementById('betAmountInput').value);
    const error = document.getElementById('betModalError');
    if (!currentUser) { error.textContent = 'Please sign in before placing a bet.'; return; }
    const minBet = Number(activeCoinSettings.min_bet) || 10;
    const maxBet = Number(activeCoinSettings.max_bet) || 1000;
    if (!Number.isFinite(amount) || amount < minBet || amount > maxBet) {
      error.textContent = `Enter an amount between ₹${minBet} and ₹${maxBet}.`; return;
    }
    if (!Number.isInteger(amount)) { error.textContent = 'Please enter a whole-number amount.'; return; }
    if (serverNow() >= roundEndsAt) {
      error.textContent = 'This round has ended. Please wait for the next round.'; return;
    }
    button.disabled = true;
    button.textContent = 'Please wait…';
    try {
      const { data: blockData, error: blockError } = await supabase.rpc('get_my_active_block');
      if (blockError) throw blockError;
      const activeBlock = Array.isArray(blockData) ? blockData[0] : blockData;
      if (activeBlock && activeBlock.is_blocked !== false) {
        throw new Error('Your account is blocked: ' + (activeBlock.reason || 'Please contact support.'));
      }
      if (isCalculating()) throw new Error('Trading is closed while the result is being calculated.');
      const { data, error: rpcError } = await supabase.rpc('place_demo_bet', {
        p_trade_no: Number(document.getElementById('detailTradeId').textContent),
        p_symbol: activeTrade.symbol,
        p_colour: selectedBetColour,
        p_amount: amount
      });
      if (rpcError) throw rpcError;
      await updateBalance();
      await loadMyBetHistory();
      closeBetModal();
      alert('Bet confirmed. ' + fmt(amount) + ' credits deducted from your wallet.');
    } catch (err) {
      error.textContent = err.message || 'Unable to place Trade. Please try again.';
    } finally {
      button.disabled = false;
      button.textContent = 'Confirm';
    }
  });

  document.getElementById('closeBetModal')?.addEventListener('click', closeBetModal);
  betModal?.addEventListener('click', e => { if (e.target === betModal) closeBetModal(); });

  function showHistoryTab(tab) {
    const gameTab = document.getElementById('gameHistoryTab');
    const myTab = document.getElementById('myHistoryTab');
    const gamePanel = document.getElementById('gameHistoryPanel');
    const myPanel = document.getElementById('myHistoryPanel');
    const showMine = tab === 'mine';
    gameTab.classList.toggle('active', !showMine);
    myTab.classList.toggle('active', showMine);
    gamePanel.classList.toggle('hidden', showMine);
    myPanel.classList.toggle('hidden', !showMine);
  }
  document.getElementById('gameHistoryTab')?.addEventListener('click', () => showHistoryTab('game'));
  document.getElementById('myHistoryTab')?.addEventListener('click', () => showHistoryTab('mine'));

  if (closeCoinDetail) closeCoinDetail.addEventListener('click', () => {
    coinDetailOverlay.classList.add('hidden');
    document.body.classList.remove('trading-open');
    if (roundTimerInterval) clearInterval(roundTimerInterval);
    if (liveBetRefreshInterval) clearInterval(liveBetRefreshInterval);
    liveBetRefreshInterval = null;
    closeBetModal();
    activeTrade = null;
  });
  window.addEventListener('resize', () => {
    if (coinDetailOverlay && !coinDetailOverlay.classList.contains('hidden')) drawTradingChart();
  });

  // ---------- Admin: Manage Users Overlay ----------
  const currentPath = window.location.pathname;
  const isAdminPage = currentPath.includes('admin.html') || currentPath.endsWith('/admin') || currentPath === '/admin';

  if (isAdminPage) {
    // ---------- MANAGE COINS OVERLAY ----------
const manageCoinsBtn = document.getElementById('adminManageCoins');
const manageCoinsOverlay = document.getElementById('manageCoinsOverlay');
const closeManageCoinsBtn = document.getElementById('closeManageCoinsOverlay');
const manageCoinsList = document.getElementById('manageCoinsList');
const addCoinBtn = document.getElementById('addCoinBtn');
const addCoinModal = document.getElementById('addCoinModal');
const addCoinForm = document.getElementById('addCoinForm');
const logoInput = document.getElementById('newCoinLogo');
const logoPreview = document.getElementById('newCoinLogoPreview');
let editingCoinId = null;
let settingsCoin = null;
let settingsCoinConfig = {};
const coinSettingsModal = document.getElementById('coinSettingsModal');
function closeCoinSettings() { coinSettingsModal?.classList.remove('open'); coinSettingsModal?.setAttribute('aria-hidden','true'); settingsCoin = null; settingsCoinConfig = {}; }
document.getElementById('closeCoinSettings')?.addEventListener('click', closeCoinSettings);
document.getElementById('cancelCoinSettings')?.addEventListener('click', closeCoinSettings);
coinSettingsModal?.addEventListener('click', e => { if (e.target === coinSettingsModal) closeCoinSettings(); });

manageCoinsBtn?.addEventListener('click', () => {
  manageCoinsOverlay?.classList.remove('hidden');
  loadManageCoins();
});
closeManageCoinsBtn?.addEventListener('click', () => manageCoinsOverlay?.classList.add('hidden'));
manageCoinsOverlay?.addEventListener('click', e => {
  if (e.target === manageCoinsOverlay) manageCoinsOverlay.classList.add('hidden');
});
function closeCoinForm() {
  addCoinModal?.classList.remove('open');
  addCoinModal?.setAttribute('aria-hidden', 'true');
}
addCoinBtn?.addEventListener('click', () => {
  editingCoinId = null; document.getElementById('addCoinTitle').textContent = 'Add Coin'; document.getElementById('saveNewCoin').textContent = 'Add Coin'; logoInput.required = true;
  addCoinForm?.reset();
  logoPreview?.classList.add('hidden');
  addCoinModal?.classList.add('open');
  addCoinModal?.setAttribute('aria-hidden', 'false');
});
document.getElementById('closeAddCoinModal')?.addEventListener('click', closeCoinForm);
document.getElementById('cancelAddCoin')?.addEventListener('click', closeCoinForm);
addCoinModal?.addEventListener('click', e => { if (e.target === addCoinModal) closeCoinForm(); });
logoInput?.addEventListener('change', () => {
  const file = logoInput.files?.[0];
  if (!file) { logoPreview?.classList.add('hidden'); return; }
  if (file.size > 2 * 1024 * 1024) {
    alert('Logo must be 2 MB or smaller.'); logoInput.value = ''; logoPreview?.classList.add('hidden'); return;
  }
  const reader = new FileReader();
  reader.onload = () => { logoPreview.src = reader.result; logoPreview.classList.remove('hidden'); };
  reader.readAsDataURL(file);
});

addCoinForm?.addEventListener('submit', async e => {
  e.preventDefault();
  const name = document.getElementById('newCoinName').value.trim();
  const symbol = document.getElementById('newCoinSymbol').value.trim().toUpperCase();
  const file = logoInput.files?.[0];
  if (!name || !symbol || (!file && !editingCoinId)) { alert('Please enter the name, symbol and logo.'); return; }
  if (file && file.size > 2 * 1024 * 1024) { alert('Logo must be 2 MB or smaller.'); return; }
  const saveBtn = document.getElementById('saveNewCoin');
  saveBtn.disabled = true; saveBtn.textContent = 'Saving...';
  try {
    let logoUrl = null;
    if (file) logoUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('Could not read logo file.')); reader.readAsDataURL(file); });
    const payload = { name, symbol }; if (logoUrl) payload.logo_url = logoUrl;
    const wasEditing = !!editingCoinId;
    const result = wasEditing ? await supabase.from('coins').update(payload).eq('id', editingCoinId) : await supabase.from('coins').insert({ ...payload, is_locked: false, is_hidden: false });
    const { error } = result;
    if (error) throw error;
    closeCoinForm();
    await loadManageCoins();
    alert(wasEditing ? 'Coin updated successfully.' : 'Coin added successfully.');
    editingCoinId = null;
  } catch (error) {
    console.error('Add coin error:', error);
    alert('Could not add coin: ' + error.message);
  } finally {
    saveBtn.disabled = false; saveBtn.textContent = editingCoinId ? 'Save Changes' : 'Add Coin';
  }
});

document.getElementById('coinSettingsForm')?.addEventListener('submit', async e => {
  e.preventDefault(); if (!settingsCoin) return;
  const values = { coin_id: settingsCoin.id, restart_time: document.getElementById('coinRestartTime').value, starting_trade_no: Number(document.getElementById('coinStartingTrade').value), timer_seconds: Number(document.getElementById('coinRoundDuration').value), calculation_seconds: Number(document.getElementById('coinCalcTime').value), min_bet: Number(document.getElementById('coinMinBet').value), max_bet: Number(document.getElementById('coinMaxBet').value), updated_at: new Date().toISOString() };
  if (!Number.isInteger(values.starting_trade_no) || values.starting_trade_no < 1 || !Number.isInteger(values.min_bet) || !Number.isInteger(values.max_bet) || values.min_bet < 1 || values.max_bet < values.min_bet) { alert('Check trade number and bet limits. Maximum bet must be at least the minimum bet.'); return; }
  if (!Number.isInteger(values.calculation_seconds) || values.calculation_seconds < 0 || values.calculation_seconds >= values.timer_seconds) { alert('Calculation time must be a whole number, from 0 up to less than the timer duration.'); return; }
  const btn = document.getElementById('saveCoinSettings'); btn.disabled = true; btn.textContent = 'Saving...';
  try {
    const c = settingsCoinConfig || {};
    const { error } = await supabase.rpc('admin_save_coin_game_settings', {
      p_coin_id: values.coin_id, p_restart_time: values.restart_time, p_starting_trade_no: values.starting_trade_no,
      p_timer_seconds: values.timer_seconds, p_calculation_seconds: values.calculation_seconds, p_min_bet: values.min_bet, p_max_bet: values.max_bet,
      p_red_min_bp: Number(c.red_min_bp ?? 3500), p_red_max_bp: Number(c.red_max_bp ?? 4000),
      p_blue_min_bp: Number(c.blue_min_bp ?? 2000), p_blue_max_bp: Number(c.blue_max_bp ?? 2500),
      p_green_min_bp: Number(c.green_min_bp ?? 3500), p_green_max_bp: Number(c.green_max_bp ?? 4500),
      p_red_multiplier: Number(c.red_multiplier ?? 2), p_blue_multiplier: Number(c.blue_multiplier ?? 2.5),
      p_green_multiplier: Number(c.green_multiplier ?? 3), p_service_charge_percent: Number(c.service_charge_percent ?? 0)
    });
    if (error) throw error; closeCoinSettings(); alert('Coin settings saved. Server time and future rounds will use the updated settings.');
  }
  catch (err) { alert('Could not save settings: ' + err.message); }
  finally { btn.disabled = false; btn.textContent = 'Save Settings'; }
});

async function loadManageCoins() {
  if (!manageCoinsList) return;
  manageCoinsList.innerHTML = '<p class="text-muted">Loading coins...</p>';
  const { data: coins, error } = await supabase.from('coins')
    .select('id,name,symbol,logo_url,price,change,is_locked,is_hidden')
    .order('created_at', { ascending: true });
  if (error) {
    console.error('Manage coins load error:', error);
    manageCoinsList.innerHTML = '<p class="text-muted">Unable to load coins. Create the coins table using the SQL setup file.</p>';
    return;
  }
  manageCoinsList.innerHTML = '';
  (coins || []).forEach(coin => {
    const row = document.createElement('div'); row.className = 'manage-coin-row';
    const info = document.createElement('div'); info.className = 'manage-coin-info';
    const img = document.createElement('img'); img.src = coin.logo_url; img.alt = coin.symbol;
    const textWrap = document.createElement('div'); textWrap.className = 'manage-coin-text';
    const name = document.createElement('strong'); name.textContent = coin.name;
    const symbol = document.createElement('small'); symbol.textContent = coin.symbol;
    textWrap.append(name, symbol); info.append(img, textWrap);
    const status = document.createElement('span'); status.className = 'manage-coin-status';
    status.textContent = coin.is_locked ? 'Locked' : (coin.is_hidden ? 'Hidden' : 'Active');
    if (coin.is_locked) status.classList.add('status-locked');
    else if (coin.is_hidden) status.classList.add('status-hidden');

    const menuBtn = document.createElement('button'); menuBtn.className = 'coin-more-btn';
    menuBtn.type = 'button'; menuBtn.textContent = '⋮'; menuBtn.setAttribute('aria-label', 'More options for ' + coin.name);
    const dropdown = document.createElement('div'); dropdown.className = 'coin-dropdown hidden';
    const options = [
      { label: coin.is_locked ? 'Unlock' : 'Lock', action: 'lock' },
      { label: coin.is_hidden ? 'Unhide' : 'Hide', action: 'hide' },
      { label: 'M&M', action: 'mm' },
      { label: 'Remove', action: 'remove', danger: true },
      { label: 'Graph', action: 'graph' },
      { label: 'Edit', action: 'edit' }
    ];
    options.forEach(option => {
      const item = document.createElement('button'); item.type = 'button';
      item.className = 'coin-dropdown-item' + (option.danger ? ' danger' : ''); item.textContent = option.label;
      item.addEventListener('click', async ev => {
        ev.stopPropagation(); dropdown.classList.add('hidden');
        if (option.action === 'edit') {
          editingCoinId = coin.id; addCoinForm.reset();
          document.getElementById('newCoinName').value = coin.name || '';
          document.getElementById('newCoinSymbol').value = coin.symbol || '';
          document.getElementById('addCoinTitle').textContent = 'Edit Coin';
          document.getElementById('saveNewCoin').textContent = 'Save Changes';
          logoInput.required = false; if (coin.logo_url) { logoPreview.src = coin.logo_url; logoPreview.classList.remove('hidden'); } else logoPreview.classList.add('hidden');
          addCoinModal.classList.add('open'); addCoinModal.setAttribute('aria-hidden','false'); return;
        }
        if (option.action === 'mm') {
          settingsCoin = coin;
          const { data: cfg, error: cfgError } = await supabase.from('coin_game_settings').select('*').eq('coin_id', coin.id).maybeSingle();
          if (cfgError) { alert('Could not load settings. Run the supplied SQL setup first. ' + cfgError.message); return; }
          const c = cfg || {};
          settingsCoinConfig = c;
          document.getElementById('coinRestartTime').value = c.restart_time || '00:00';
          document.getElementById('coinStartingTrade').value = c.starting_trade_no || 1;
          document.getElementById('coinRoundDuration').value = String(c.timer_seconds || 45);
          document.getElementById('coinCalcTime').value = c.calculation_seconds || 0;
          document.getElementById('coinMinBet').value = c.min_bet || 10;
          document.getElementById('coinMaxBet').value = c.max_bet || 1000;
          coinSettingsModal.classList.add('open'); coinSettingsModal.setAttribute('aria-hidden','false'); return;
        }
        if (option.action === 'graph') {
          settingsCoin = coin;
          const { data: graphCfg, error: graphCfgError } = await supabase.from('coin_game_settings').select('*').eq('coin_id', coin.id).maybeSingle();
          if (graphCfgError) { alert('Could not load graph settings: ' + graphCfgError.message); return; }
          settingsCoinConfig = graphCfg || {};
          const graphOverlay = document.getElementById('coinGraphOptionsOverlay');
          const graphTitle = document.getElementById('coinGraphOptionsTitle');
          if (graphTitle) graphTitle.textContent = `${coin.name || coin.symbol || 'Coin'} — Graph`;
          if (graphOverlay) {
            graphOverlay.classList.remove('hidden');
            graphOverlay.setAttribute('aria-hidden', 'false');
            document.body.classList.add('admin-graph-options-open');
          }
          return;
        }
        const actionLabel = option.label.toLowerCase();
        const confirmed = confirm(`Are you sure you want to ${actionLabel} ${coin.name}?`);
        if (!confirmed) return;
        try {
          if (option.action === 'remove') {
            const { error: deleteError } = await supabase.from('coins').delete().eq('id', coin.id);
            if (deleteError) throw deleteError;
          } else {
            const field = option.action === 'lock' ? 'is_locked' : 'is_hidden';
            const { error: updateError } = await supabase.from('coins').update({ [field]: !coin[field] }).eq('id', coin.id);
            if (updateError) throw updateError;
          }
          await loadManageCoins();
        } catch (err) {
          console.error('Coin action error:', err);
          alert('Action failed: ' + err.message);
        }
      });
      dropdown.appendChild(item);
    });
    menuBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      manageCoinsList.querySelectorAll('.coin-dropdown').forEach(menu => { if (menu !== dropdown) menu.classList.add('hidden'); });
      dropdown.classList.toggle('hidden');
    });
    const menuWrap = document.createElement('div'); menuWrap.className = 'coin-menu-wrapper';
    menuWrap.append(menuBtn, dropdown);
    const left = document.createElement('div'); left.className = 'manage-coin-left'; left.append(info, status);
    row.append(left, menuWrap); manageCoinsList.appendChild(row);
  });
  if (!coins || coins.length === 0) manageCoinsList.innerHTML = '<p class="text-muted">No coins added yet. Tap Add Coin to create one.</p>';
}

    // ---------- ADMIN DASHBOARD OVERLAY ----------

const adminDashboardBtn = document.getElementById('adminDashboard');
const adminDashboardOverlay = document.getElementById('adminDashboardOverlay');
const closeAdminDashboardOverlay = document.getElementById('closeAdminDashboardOverlay');

// Open Dashboard
adminDashboardBtn?.addEventListener('click', () => {
    adminDashboardOverlay?.classList.remove('hidden');
});

// Close Dashboard
closeAdminDashboardOverlay?.addEventListener('click', () => {
    adminDashboardOverlay?.classList.add('hidden');
});

// Close when clicking outside the dashboard content
adminDashboardOverlay?.addEventListener('click', (e) => {
    if (e.target === adminDashboardOverlay) {
        adminDashboardOverlay.classList.add('hidden');
    }
});

// Full-screen Graph options overlay (opened from Manage Coins > ⋮ > Graph).
const coinGraphOptionsOverlay = document.getElementById('coinGraphOptionsOverlay');
const closeCoinGraphOptions = document.getElementById('closeCoinGraphOptions');
function closeCoinGraphOptionsOverlay() {
  coinGraphOptionsOverlay?.classList.add('hidden');
  coinGraphOptionsOverlay?.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('admin-graph-options-open');
}
closeCoinGraphOptions?.addEventListener('click', closeCoinGraphOptionsOverlay);
coinGraphOptionsOverlay?.addEventListener('click', (e) => {
  if (e.target === coinGraphOptionsOverlay) closeCoinGraphOptionsOverlay();
});
const graphMenu = document.getElementById('coinGraphMenu');
const graphEditor = document.getElementById('coinGraphEditor');
function showGraphMenu() { graphMenu?.classList.remove('hidden'); graphEditor?.classList.add('hidden'); graphEditor?.replaceChildren(); }
document.getElementById('backToGraphMenu')?.addEventListener('click', closeCoinGraphOptionsOverlay);
coinGraphOptionsOverlay?.querySelectorAll('[data-coin-graph-option]').forEach((button) => {
  button.addEventListener('click', () => {
    if (!settingsCoin || !graphEditor || !graphMenu) return;
    const c = settingsCoinConfig || {};
    const option = button.dataset.coinGraphOption;
    const field = (id,label,value,step='0.01') => `<label class="form-group"><span>${label}</span><input id="${id}" type="number" min="0" step="${step}" value="${value}"></label>`;
    if (option === 'custom') { showCustomCandles(); return; }
    if (option === 'lp') { showLpSettings(); return; }
    if (option === 'sfhc') { showSfhcSettings(); return; }
    let fields = '';
    if (option === 'profit') fields = field('gRedMult','Red multiplier (×)',c.red_multiplier ?? 2)+field('gBlueMult','Blue multiplier (×)',c.blue_multiplier ?? 2.5)+field('gGreenMult','Green multiplier (×)',c.green_multiplier ?? 3);
    if (option === 'service') fields = field('gService','Service charge (%)',c.service_charge_percent ?? 0);
    if (option === 'random') fields = field('gRedMin','Red minimum (%)',(c.red_min_bp ?? 3500)/100)+field('gRedMax','Red maximum (%)',(c.red_max_bp ?? 4000)/100)+field('gBlueMin','Blue minimum (%)',(c.blue_min_bp ?? 2000)/100)+field('gBlueMax','Blue maximum (%)',(c.blue_max_bp ?? 2500)/100)+field('gGreenMin','Green minimum (%)',(c.green_min_bp ?? 3500)/100)+field('gGreenMax','Green maximum (%)',(c.green_max_bp ?? 4500)/100);
    const title = option === 'profit' ? 'Profit multipliers' : option === 'service' ? 'Service charge' : 'Random candle probabilities';
    graphMenu.classList.add('hidden'); graphEditor.classList.remove('hidden');
    graphEditor.innerHTML = `<h3>${title}</h3>${fields}<p class="text-muted">Changes apply to newly generated candles. Existing candles keep their saved settings.</p><button type="button" class="admin-btn" id="saveGraphSettings">Save settings</button><button type="button" class="admin-btn" id="backGraphEditor">Back to Profit / Service / Random</button>`;
    document.getElementById('backGraphEditor')?.addEventListener('click', showGraphMenu);
    document.getElementById('saveGraphSettings')?.addEventListener('click', async () => {
      const val = id => Number(document.getElementById(id)?.value);
      const payload = {
        p_coin_id: settingsCoin.id, p_restart_time: c.restart_time || '00:00', p_starting_trade_no: Number(c.starting_trade_no || 1),
        p_timer_seconds: Number(c.timer_seconds || 45), p_calculation_seconds: Number(c.calculation_seconds || 0), p_min_bet: Number(c.min_bet || 10), p_max_bet: Number(c.max_bet || 1000),
        p_red_min_bp: Number(c.red_min_bp ?? 3500), p_red_max_bp: Number(c.red_max_bp ?? 4000), p_blue_min_bp: Number(c.blue_min_bp ?? 2000), p_blue_max_bp: Number(c.blue_max_bp ?? 2500), p_green_min_bp: Number(c.green_min_bp ?? 3500), p_green_max_bp: Number(c.green_max_bp ?? 4500),
        p_red_multiplier: Number(c.red_multiplier ?? 2), p_blue_multiplier: Number(c.blue_multiplier ?? 2.5), p_green_multiplier: Number(c.green_multiplier ?? 3), p_service_charge_percent: Number(c.service_charge_percent ?? 0)
      };
      if (option === 'profit') { payload.p_red_multiplier=val('gRedMult'); payload.p_blue_multiplier=val('gBlueMult'); payload.p_green_multiplier=val('gGreenMult'); }
      if (option === 'service') payload.p_service_charge_percent=val('gService');
      if (option === 'random') { payload.p_red_min_bp=Math.round(val('gRedMin')*100); payload.p_red_max_bp=Math.round(val('gRedMax')*100); payload.p_blue_min_bp=Math.round(val('gBlueMin')*100); payload.p_blue_max_bp=Math.round(val('gBlueMax')*100); payload.p_green_min_bp=Math.round(val('gGreenMin')*100); payload.p_green_max_bp=Math.round(val('gGreenMax')*100); }
      const save = document.getElementById('saveGraphSettings'); save.disabled=true; save.textContent='Saving...';
      try { const {error}=await supabase.rpc('admin_save_coin_game_settings',payload); if(error) throw error; settingsCoinConfig={...c,red_min_bp:payload.p_red_min_bp,red_max_bp:payload.p_red_max_bp,blue_min_bp:payload.p_blue_min_bp,blue_max_bp:payload.p_blue_max_bp,green_min_bp:payload.p_green_min_bp,green_max_bp:payload.p_green_max_bp,red_multiplier:payload.p_red_multiplier,blue_multiplier:payload.p_blue_multiplier,green_multiplier:payload.p_green_multiplier,service_charge_percent:payload.p_service_charge_percent}; alert('Saved. Settings apply to future candles.'); showGraphMenu(); }
      catch(err) { alert('Could not save settings: '+err.message); save.disabled=false; save.textContent='Save settings'; }
    });
  });
 });

// Admin > Manage Coin > Graph > LP: per-coin lowest-total-stake mode.
async function showLpSettings() {
  if (!settingsCoin || !graphMenu || !graphEditor) return;
  graphMenu.classList.add('hidden');
  graphEditor.classList.remove('hidden');
  graphEditor.innerHTML = '<h3>LP — Lowest Total Money</h3><p class="text-muted">When LP is ON, after betting closes the colour with the lowest total amount wagered wins. Custom candles always take priority. Ties and rounds with no bets use the existing Random settings. The setting applies to rounds generated after it is changed.</p><p id="lpCurrentStatus" class="text-muted">Loading LP setting...</p><button type="button" class="admin-btn" id="toggleLpMode" disabled>Loading...</button><button type="button" class="admin-btn" id="backLpGraph">Back to Graph options</button>';
  document.getElementById('backLpGraph')?.addEventListener('click', showGraphMenu);
  const status = document.getElementById('lpCurrentStatus');
  const toggle = document.getElementById('toggleLpMode');
  try {
    const { data, error } = await supabase.from('coin_game_settings').select('lp_enabled').eq('coin_id', settingsCoin.id).maybeSingle();
    if (error) throw error;
    const enabled = Boolean(data?.lp_enabled);
    settingsCoinConfig = { ...(settingsCoinConfig || {}), lp_enabled: enabled };
    status.textContent = `LP is currently ${enabled ? 'ON' : 'OFF'} for ${settingsCoin.name || settingsCoin.symbol}.`;
    toggle.disabled = false;
    toggle.textContent = enabled ? 'Turn LP OFF' : 'Turn LP ON';
    toggle.addEventListener('click', async () => {
      toggle.disabled = true;
      toggle.textContent = 'Saving...';
      try {
        const { error: saveError } = await supabase.rpc('admin_set_coin_lp_enabled', { p_coin_id: settingsCoin.id, p_enabled: !enabled });
        if (saveError) throw saveError;
        settingsCoinConfig = { ...(settingsCoinConfig || {}), lp_enabled: !enabled };
        await showLpSettings();
      } catch (saveErr) {
        alert('Could not update LP: ' + saveErr.message);
        toggle.disabled = false;
        toggle.textContent = enabled ? 'Turn LP OFF' : 'Turn LP ON';
      }
    });
  } catch (err) {
    status.textContent = 'Could not load LP setting. Run the LP SQL setup first.';
    toggle.disabled = true;
    alert('Could not load LP setting: ' + err.message);
  }
}

// Admin > Manage Coin > Graph > SF&HC: configure and refresh per-user deposit-based thresholds.
// These thresholds are for transparent balance monitoring only; they do not alter candle outcomes or win probabilities.
async function showSfhcSettings() {
  if (!settingsCoin || !graphMenu || !graphEditor) return;
  graphMenu.classList.add('hidden');
  graphEditor.classList.remove('hidden');
  graphEditor.innerHTML = `
    <h3>SF&amp;HC — Balance Thresholds</h3>
    <p class="text-muted">Set the percentage ranges calculated from each user's completed deposits. Press Update SF&amp;HC to capture deposits and assign new random thresholds. Existing thresholds stay unchanged until the next update.</p>
    <label class="form-group"><span>Minimum SF (%)</span><input id="sfMinPercent" type="number" min="0.01" step="0.01" value="60"></label>
    <label class="form-group"><span>Maximum SF (%)</span><input id="sfMaxPercent" type="number" min="0.01" step="0.01" value="70"></label>
    <label class="form-group"><span>Minimum HC (%)</span><input id="hcMinPercent" type="number" min="0.01" step="0.01" value="120"></label>
    <label class="form-group"><span>Maximum HC (%)</span><input id="hcMaxPercent" type="number" min="0.01" step="0.01" value="130"></label>
    <p id="sfhcCurrentStatus" class="text-muted">Loading SF&amp;HC settings...</p>
    <button type="button" class="admin-btn" id="saveSfhcSettings" disabled>Save settings</button>
    <button type="button" class="admin-btn" id="toggleSfhcMode" disabled>Loading...</button>
    <button type="button" class="admin-btn" id="captureSfhcNow" disabled>Update SF&amp;HC</button>
    <p class="text-muted">Update SF&amp;HC records the current total of completed deposits and randomly assigns each user's SF and HC percentages within the ranges above. It does not change winning chances.</p>
    <button type="button" class="admin-btn" id="backSfhcGraph">Back to Graph options</button>`;

  document.getElementById('backSfhcGraph')?.addEventListener('click', showGraphMenu);
  const status = document.getElementById('sfhcCurrentStatus');
  const save = document.getElementById('saveSfhcSettings');
  const toggle = document.getElementById('toggleSfhcMode');
  const capture = document.getElementById('captureSfhcNow');
  const input = id => document.getElementById(id);
  const readRanges = () => ({
    sfMin: Number(input('sfMinPercent').value), sfMax: Number(input('sfMaxPercent').value),
    hcMin: Number(input('hcMinPercent').value), hcMax: Number(input('hcMaxPercent').value)
  });
  let enabled = false;
  try {
    const { data, error } = await supabase.from('coin_game_settings')
      .select('sf_min_percent,sf_max_percent,hc_min_percent,hc_max_percent,sfhc_enabled,lp_enabled')
      .eq('coin_id', settingsCoin.id).maybeSingle();
    if (error) throw error;
    const cfg = data || {};
    input('sfMinPercent').value = cfg.sf_min_percent ?? 60;
    input('sfMaxPercent').value = cfg.sf_max_percent ?? 70;
    input('hcMinPercent').value = cfg.hc_min_percent ?? 120;
    input('hcMaxPercent').value = cfg.hc_max_percent ?? 130;
    enabled = Boolean(cfg.sfhc_enabled);
    settingsCoinConfig = { ...(settingsCoinConfig || {}), ...cfg };
    status.textContent = `SF&HC is currently ${enabled ? 'ON' : 'OFF'} for ${settingsCoin.name || settingsCoin.symbol}. LP is ${cfg.lp_enabled ? 'ON' : 'OFF'}.`;
    save.disabled = false;
    toggle.disabled = false;
    capture.disabled = false;
    toggle.textContent = enabled ? 'Turn SF&HC OFF' : 'Turn SF&HC ON';
  } catch (err) {
    status.textContent = 'Could not load SF&HC settings. Check that the SF&HC SQL setup has been run.';
    alert('Could not load SF&HC settings: ' + err.message);
    return;
  }

  save.addEventListener('click', async () => {
    const r = readRanges();
    if (![r.sfMin,r.sfMax,r.hcMin,r.hcMax].every(Number.isFinite) || r.sfMin <= 0 || r.sfMax < r.sfMin || r.hcMin <= r.sfMax || r.hcMax < r.hcMin) {
      alert('Enter valid ranges. HC minimum must be greater than SF maximum.'); return;
    }
    save.disabled = true; save.textContent = 'Saving...';
    try {
      const { data, error } = await supabase.rpc('admin_save_coin_sfhc_settings', {
        p_coin_id: settingsCoin.id, p_sf_min_percent: r.sfMin, p_sf_max_percent: r.sfMax,
        p_hc_min_percent: r.hcMin, p_hc_max_percent: r.hcMax, p_enabled: enabled
      });
      if (error) throw error;
      settingsCoinConfig = { ...(settingsCoinConfig || {}), sf_min_percent:r.sfMin, sf_max_percent:r.sfMax,
        hc_min_percent:r.hcMin, hc_max_percent:r.hcMax, sfhc_enabled:enabled, lp_enabled: enabled ? false : settingsCoinConfig?.lp_enabled };
      status.textContent = `Settings saved. SF&HC is ${enabled ? 'ON' : 'OFF'}.`;
      alert('SF&HC settings saved.');
    } catch (err) { alert('Could not save SF&HC settings: ' + err.message); }
    finally { save.disabled = false; save.textContent = 'Save settings'; }
  });

  toggle.addEventListener('click', async () => {
    const next = !enabled;
    const r = readRanges();
    if (![r.sfMin,r.sfMax,r.hcMin,r.hcMax].every(Number.isFinite) || r.sfMin <= 0 || r.sfMax < r.sfMin || r.hcMin <= r.sfMax || r.hcMax < r.hcMin) {
      alert('Enter valid ranges and save them before changing the mode.'); return;
    }
    toggle.disabled = true; toggle.textContent = 'Saving...';
    try {
      const { error } = await supabase.rpc('admin_save_coin_sfhc_settings', {
        p_coin_id: settingsCoin.id, p_sf_min_percent: r.sfMin, p_sf_max_percent: r.sfMax,
        p_hc_min_percent: r.hcMin, p_hc_max_percent: r.hcMax, p_enabled: next
      });
      if (error) throw error;
      enabled = next;
      settingsCoinConfig = { ...(settingsCoinConfig || {}), sf_min_percent:r.sfMin, sf_max_percent:r.sfMax,
        hc_min_percent:r.hcMin, hc_max_percent:r.hcMax, sfhc_enabled:enabled,
        lp_enabled: enabled ? false : settingsCoinConfig?.lp_enabled };
      status.textContent = `SF&HC is now ${enabled ? 'ON' : 'OFF'} for ${settingsCoin.name || settingsCoin.symbol}.`;
      toggle.textContent = enabled ? 'Turn SF&HC OFF' : 'Turn SF&HC ON';
      alert(enabled ? 'SF&HC enabled. LP has been turned OFF.' : 'SF&HC disabled.');
    } catch (err) {
      alert('Could not update SF&HC: ' + err.message);
      toggle.textContent = enabled ? 'Turn SF&HC OFF' : 'Turn SF&HC ON';
    } finally { toggle.disabled = false; }
  });

  capture.addEventListener('click', async () => {
    if (!confirm('Capture each user\'s current completed deposits and assign new random SF and HC thresholds? Existing thresholds will be replaced.')) return;
    capture.disabled = true; capture.textContent = 'Updating...';
    try {
      const { data, error } = await supabase.rpc('admin_capture_coin_sfhc', { p_coin_id: settingsCoin.id });
      if (error) throw error;
      const count = data?.users_captured ?? 'unknown';
      status.textContent = `Updated SF&HC thresholds for ${count} users.`;
      alert(`SF&HC updated successfully. Users captured: ${count}.`);
    } catch (err) {
      alert('Could not update SF&HC: ' + err.message);
    } finally { capture.disabled = false; capture.textContent = 'Update SF&HC'; }
  });
}

// Admin > Manage Coin > Graph > Custom: queue, edit and remove forced candle colours.
async function showCustomCandles(editTrade = null, editColour = 'green') {
  if (!settingsCoin || !graphMenu || !graphEditor) return;
  graphMenu.classList.add('hidden');
  graphEditor.classList.remove('hidden');
  graphEditor.innerHTML = '<h3>Custom candles</h3><p class="text-muted">Choose a trade number and its candle colour. You can add as many future trades as you need. A candle cannot be changed after the server has generated it.</p><div id="customCandleForm" class="custom-candle-form"><label class="form-group"><span>Trade number</span><input id="customTradeNo" type="number" min="1" step="1" inputmode="numeric" placeholder="e.g. 2222222"></label><label class="form-group"><span>Candle colour</span><select id="customCandleColour" class="form-input"><option value="red">Red</option><option value="green">Green</option><option value="blue">Blue</option></select></label><button type="button" class="admin-btn" id="saveCustomCandle">Save custom candle</button></div><h3>Scheduled custom candles</h3><div id="customCandleRows"><p class="text-muted">Loading...</p></div><button type="button" class="admin-btn" id="backCustomCandles">Back to Graph options</button>';
  if (editTrade !== null) { document.getElementById('customTradeNo').value = editTrade; document.getElementById('customCandleColour').value = editColour; document.getElementById('saveCustomCandle').textContent = 'Update custom candle'; }
  document.getElementById('backCustomCandles')?.addEventListener('click', showGraphMenu);
  document.getElementById('saveCustomCandle')?.addEventListener('click', async () => {
    const tradeNo = Number(document.getElementById('customTradeNo').value);
    const colour = document.getElementById('customCandleColour').value;
    const btn = document.getElementById('saveCustomCandle');
    if (!Number.isSafeInteger(tradeNo) || tradeNo < 1) { alert('Enter a valid trade number.'); return; }
    btn.disabled = true; btn.textContent = 'Saving...';
    try {
      const { error } = await supabase.rpc('admin_save_custom_candle', { p_coin_id: settingsCoin.id, p_trade_no: tradeNo, p_winning_colour: colour });
      if (error) throw error;
      await showCustomCandles();
      alert('Custom candle saved. It will be used when that trade is generated.');
    } catch (err) { alert('Could not save custom candle: ' + err.message); btn.disabled = false; btn.textContent = 'Save custom candle'; }
  });
  await loadCustomCandleRows();
}

async function loadCustomCandleRows() {
  const host = document.getElementById('customCandleRows');
  if (!host || !settingsCoin) return;
  try {
    const { data, error } = await supabase.rpc('admin_list_custom_candles', { p_coin_id: settingsCoin.id });
    if (error) throw error;
    const rows = Array.isArray(data) ? data : [];
    if (!rows.length) { host.innerHTML = '<p class="text-muted">No custom candles scheduled for this coin.</p>'; return; }
    host.innerHTML = rows.map(row => `<div class="admin-btn custom-candle-row"><span><strong>Trade ${Number(row.trade_no)}</strong><small>${String(row.winning_colour).toUpperCase()}${row.is_generated ? ' · Generated (locked)' : ' · Scheduled'}</small></span><span class="custom-candle-actions"><button type="button" data-custom-edit="${Number(row.trade_no)}" data-custom-colour="${row.winning_colour}" ${row.is_generated ? 'disabled' : ''}>Edit</button><button type="button" data-custom-delete="${Number(row.trade_no)}" ${row.is_generated ? 'disabled' : ''}>Remove</button></span></div>`).join('');
    host.querySelectorAll('[data-custom-edit]:not(:disabled)').forEach(btn => btn.addEventListener('click', () => showCustomCandles(Number(btn.dataset.customEdit), btn.dataset.customColour)));
    host.querySelectorAll('[data-custom-delete]:not(:disabled)').forEach(btn => btn.addEventListener('click', async () => {
      const tradeNo = Number(btn.dataset.customDelete);
      if (!confirm(`Remove the custom candle for trade ${tradeNo}?`)) return;
      btn.disabled = true;
      const { error } = await supabase.rpc('admin_delete_custom_candle', { p_coin_id: settingsCoin.id, p_trade_no: tradeNo });
      if (error) { alert('Could not remove custom candle: ' + error.message); btn.disabled = false; return; }
      await loadCustomCandleRows();
    }));
  } catch (err) { host.innerHTML = `<p class="text-muted">Could not load custom candles: ${String(err.message).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</p>`; }
}

    const manageUsersBtn = document.getElementById('adminManageUsers');
    const manageUsersOverlay = document.getElementById('manageUsersOverlay');
    const closeManageUsersOverlay = document.getElementById('closeManageUsersOverlay');
    const usersListItems = document.getElementById('usersListItems');
    const totalUsersCount = document.getElementById('totalUsersCount');

    // ---------- ADMIN WALLET FUNCTIONALITY ----------

// Get Wallet elements
const adminWalletBtn = document.getElementById('adminWallet');
const adminWalletOverlay = document.getElementById('adminWalletOverlay');

const walletMenuLimits = document.getElementById('walletMenuLimits');
const walletMenuAccounts = document.getElementById('walletMenuAccounts');

const adminLimitsOverlay = document.getElementById('adminLimitsOverlay');
const adminAccountsOverlay = document.getElementById('adminAccountsOverlay');

// Open Wallet overlay
adminWalletBtn?.addEventListener('click', () => {
    adminWalletOverlay.classList.remove('hidden');
});

// Close Wallet overlay
document.getElementById('closeAdminWalletOverlay')
.addEventListener('click', () => {
    adminWalletOverlay.classList.add('hidden');
});

// Open Limits
walletMenuLimits?.addEventListener('click', async () => {

    const { data, error } = await supabase
        .from('wallet_settings')
        .select('*')
        .eq('id', 1)
        .single();

    if (error) {
        alert('Could not load wallet settings: ' + error.message);
        return;
    }

    document.getElementById('adminMinDeposit').value = data.min_deposit;
    document.getElementById('adminMaxDeposit').value = data.max_deposit;

    document.getElementById('adminMinWithdraw').value = data.min_withdraw;
    document.getElementById('adminMaxWithdraw').value = data.max_withdraw;

    document.getElementById('adminMaxWithdrawWeek').value =
        data.weekly_withdraw_limit;

    adminWalletOverlay.classList.add('hidden');
    adminLimitsOverlay.classList.remove('hidden');

});

// Open Accounts
walletMenuAccounts?.addEventListener('click', () => {

    adminWalletOverlay.classList.add('hidden');

    adminAccountsOverlay.classList.remove('hidden');

});

// Close Limits
document.getElementById('closeAdminLimitsOverlay')
.addEventListener('click', () => {
    adminLimitsOverlay.classList.add('hidden');
});

// Close Accounts
document.getElementById('closeAdminAccountsOverlay')
.addEventListener('click', () => {
    adminAccountsOverlay.classList.add('hidden');
});

    // ---------- SAVE WALLET LIMITS ----------



    document.getElementById('saveWalletSettings')
.addEventListener('click', async () => {

    const limits = {
        id: 1,

        min_deposit: Number(
            document.getElementById('adminMinDeposit').value
        ),

        max_deposit: Number(
            document.getElementById('adminMaxDeposit').value
        ),

        min_withdraw: Number(
            document.getElementById('adminMinWithdraw').value
        ),

        max_withdraw: Number(
            document.getElementById('adminMaxWithdraw').value
        ),

        weekly_withdraw_limit: Number(
            document.getElementById('adminMaxWithdrawWeek').value
        ),

        updated_at: new Date().toISOString()
    };

    if (Object.values(limits).some(value =>
        typeof value === 'number' &&
        (!Number.isFinite(value) || value < 0)
    )) {
        alert('Please enter valid amounts.');
        return;
    }

    if (
        limits.min_deposit > limits.max_deposit ||
        limits.min_withdraw > limits.max_withdraw ||
        limits.weekly_withdraw_limit < limits.min_withdraw
    ) {
        alert('Please check your wallet limits.');
        return;
    }

    const { error } = await supabase
        .from('wallet_settings')
        .upsert(limits, { onConflict: 'id' });

    if (error) {
        alert('Failed to save settings: ' + error.message);
        return;
    }

  alert('Wallet settings saved successfully!');

});

 // ---------- REAL USERS FROM SUPABASE ----------

let realUsers = [];

let selectedUserEmail = '';
let selectedUserCurrentBalance = 0;

const searchUsers = document.getElementById('searchUsers');

// Search users
if (searchUsers) {
  searchUsers.addEventListener('input', () => {
    renderUsersList();
  });
}

// Open Manage Users
if (manageUsersBtn && manageUsersOverlay) {
  manageUsersBtn.addEventListener('click', async () => {
    manageUsersOverlay.classList.remove('hidden');
    await renderUsersList();
  });
}

// Close Manage Users
if (closeManageUsersOverlay && manageUsersOverlay) {
  closeManageUsersOverlay.addEventListener('click', () => {
    manageUsersOverlay.classList.add('hidden');
    document.getElementById('addMoneyToUserOverlay')?.classList.add('hidden');
  });
}

manageUsersOverlay?.addEventListener('click', (e) => {
  if (e.target === manageUsersOverlay) {
    manageUsersOverlay.classList.add('hidden');
    document.getElementById('addMoneyToUserOverlay')?.classList.add('hidden');
  }
});

// Load real users from secure Supabase function
async function renderUsersList() {

  if (!usersListItems) return;

  usersListItems.innerHTML = '<p>Loading users...</p>';

  if (!window.supabase || !window.supabase.rpc) {
    usersListItems.innerHTML = '<p>Supabase connection unavailable.</p>';
    return;
  }

  const { data, error } = await window.supabase.rpc('admin_list_users');

  if (error) {
    console.error('Admin users error:', error);
    usersListItems.innerHTML =
      '<p>Unable to load users. Check admin permissions.</p>';
    return;
  }

  realUsers = data || [];

  // Sort users alphabetically
  realUsers.sort((a, b) =>
    (a.email || '').localeCompare(b.email || '')
  );

  // Update total users count
  if (totalUsersCount) {
    totalUsersCount.textContent = realUsers.length;
  }

  // Search filter
  const searchTerm =
    searchUsers?.value.trim().toLowerCase() || '';

  const filteredUsers = realUsers.filter(user =>
    (user.email || '').toLowerCase().includes(searchTerm)
  );

  if (filteredUsers.length === 0) {
    usersListItems.innerHTML = '<p>No users found.</p>';
    return;
  }

  // Display real users
  usersListItems.innerHTML = filteredUsers.map(user => `
    <div class="user-row" data-email="${user.email || ''}">

      <div class="user-info">
        <div class="user-email">
          ${user.email || 'No email'}
        </div>
      </div>

      <div class="user-balance">
        ₹${Number(user.balance || 0).toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        })}
      </div>

      <div class="user-actions">
        <button class="gear-btn"
          data-email="${user.email || ''}">
          ⚙
        </button>
      </div>

    </div>
  `).join('');

  // Gear menu
  document.querySelectorAll('.gear-btn').forEach(btn => {

    btn.addEventListener('click', (e) => {

      e.stopPropagation();

      const email = btn.dataset.email;

      const user = realUsers.find(u => u.email === email);

      if (!user) return;

      selectedUserEmail = user.email;
      selectedUserCurrentBalance = Number(user.balance || 0);

      document.getElementById('gearDropdown')?.remove();

      const gearDropdown = document.createElement('div');

      gearDropdown.id = 'gearDropdown';
      gearDropdown.className = 'gear-dropdown';
      gearDropdown.dataset.userEmail = user.email || '';

      gearDropdown.innerHTML = `
        <button type="button" class="gear-dropdown-item" data-action="add">Add Balance</button>
        <button type="button" class="gear-dropdown-item" data-action="remove">Remove Balance</button>
        <button type="button" class="gear-dropdown-item" data-action="history">History</button>
        <button type="button" class="gear-dropdown-item" data-action="game-history">G History</button>
        <button type="button" class="gear-dropdown-item" data-action="block">Block User</button>
        <button type="button" class="gear-dropdown-item" data-action="partnership" data-user-email="${user.email || ''}">Partnership</button>
        <button type="button" class="gear-dropdown-item" data-action="delete-user" style="color:#dc2626">Remove User</button>
      `;

      const rect = btn.getBoundingClientRect();

      gearDropdown.style.position = 'fixed';
      gearDropdown.style.zIndex = '10001';
      gearDropdown.style.left = (rect.right - 140) + 'px';
      gearDropdown.style.right = 'auto';
      gearDropdown.style.top = (rect.bottom + 8) + 'px';

      document.body.appendChild(gearDropdown);
      // Open upwards when there is not enough room below the gear button.
      const menuHeight = gearDropdown.offsetHeight;
      if (rect.bottom + 8 + menuHeight > window.innerHeight) {
        gearDropdown.style.top = Math.max(8, rect.top - 8 - menuHeight) + 'px';
      }
      gearDropdown.querySelectorAll('.gear-dropdown-item').forEach((item) => {
        item.addEventListener('click', () => {
          const action = item.dataset.action;
          gearDropdown.remove();
          if (action === 'add') openAddMoneyToUser(user);
          else if (action === 'remove') openRemoveMoneyToUser(user);
          else if (action === 'history') openUserHistory(user.email);
          else if (action === 'game-history') openUserGameHistory(user);
          else if (action === 'block') openBlockUser(user);
          else if (action === 'delete-user') removeUser(user);
        });
      });

      setTimeout(() => {

        document.addEventListener('click', function closeDropdown(e) {

          if (!gearDropdown.contains(e.target)) {
            gearDropdown.remove();
            document.removeEventListener('click', closeDropdown);
          }

        });

      }, 50);

    });

  });

}

// Make the user-list refresh available to the Remove Balance handler below,
// which is registered outside the Manage Users block.
window.renderUsersList = renderUsersList;

window.renderUsersList = renderUsersList;

// ---------- REMOVE USER ----------
async function removeUser(user) {
  if (!user.id) { alert('User ID is missing. Ensure admin_list_users returns the user id.'); return; }
  const bal = '₹' + Number(user.balance || 0).toLocaleString('en-IN');
  if (!confirm(`Remove ${user.email}?\n\nWallet balance: ${bal}\nThe account, balance, bets and transaction history will be permanently deleted. If they sign in again, they start from zero.\n\nThis cannot be undone.`)) return;
  const { error } = await window.supabase.rpc('admin_delete_user', { p_user_id: user.id });
  if (error) { alert('Could not remove user: ' + error.message); return; }
  alert('User removed.');
  await renderUsersList();
}

// ---------- USER BLOCK MANAGEMENT ----------
let blockTargetUser = null;
const blockOverlay = document.getElementById('blockUserOverlay');
const blockForm = document.getElementById('blockUserForm');
const blockedOverlay = document.getElementById('blockedUsersOverlay');

function openBlockUser(user) {
  blockTargetUser = user;
  document.getElementById('blockTargetUser').textContent = user.email || 'Selected user';
  document.getElementById('blockReason').value = '';
  document.getElementById('blockDays').value = '7';
  blockOverlay?.classList.remove('hidden');
}
document.getElementById('cancelBlockUser')?.addEventListener('click', () => blockOverlay?.classList.add('hidden'));
blockForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const targetId = blockTargetUser?.id || blockTargetUser?.user_id;
  if (!targetId) { alert('User ID is missing. Ensure admin_list_users returns the user id.'); return; }
  const reason = document.getElementById('blockReason').value.trim();
  const days = Number(document.getElementById('blockDays').value);
  if (!reason || !Number.isInteger(days) || days < 1 || days > 3650) { alert('Enter a reason and a valid number of days (1–3650).'); return; }
  const { error } = await supabase.rpc('admin_block_user', {
    p_user_id: targetId, p_reason: reason, p_days: days
  });
  if (error) { alert(error.message); return; }
  blockOverlay.classList.add('hidden');
  alert('User blocked successfully.');
  await renderUsersList();
});

async function loadBlockedUsers() {
  const box = document.getElementById('blockedUsersList');
  if (!box) return;
  box.textContent = 'Loading...';
  const { data, error } = await supabase.rpc('admin_list_blocked_users');
  if (error) { box.textContent = error.message; return; }
  const rows = data || [];
  if (!rows.length) { box.textContent = 'No currently blocked users.'; return; }
  box.innerHTML = rows.map(row => `
    <div class="card card-pad mt-16">
      <strong>${String(row.email || 'User').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</strong>
      <p>Reason: ${String(row.reason || '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</p>
      <p>Expires: ${new Date(row.expires_at).toLocaleString()}</p>
      <p>Days remaining: ${Math.max(0, Number(row.days_remaining || 0))}</p>
      <button class="btn btn-primary mt-16" data-unblock-id="${row.id}">Unblock now</button>
    </div>`).join('');
  box.querySelectorAll('[data-unblock-id]').forEach(btn => btn.addEventListener('click', async () => {
    if (!confirm('Unblock this user now?')) return;
    const { error: unblockError } = await supabase.rpc('admin_unblock_user', { p_block_id: Number(btn.dataset.unblockId) });
    if (unblockError) { alert(unblockError.message); return; }
    await loadBlockedUsers();
    await renderUsersList();
  }));
}
document.getElementById('openBlockedUsers')?.addEventListener('click', async () => {
  blockedOverlay?.classList.remove('hidden');
  await loadBlockedUsers();
});
document.getElementById('closeBlockedUsers')?.addEventListener('click', () => blockedOverlay?.classList.add('hidden'));


   
    
    const addMoneyOverlay = document.getElementById('addMoneyToUserOverlay');
    const addMoneyUserName = document.getElementById('addMoneyUserName');
    const addMoneyAmount = document.getElementById('addMoneyAmount');
    const addMoneyCurrentBalance = document.getElementById('addMoneyCurrentBalance');
    const addMoneyDescription = document.getElementById('addMoneyDescription');
    const cancelAddMoney = document.getElementById('cancelAddMoneyToUser');
    const confirmAddMoney = document.getElementById('confirmAddMoneyToUser');

    function openAddMoneyToUser(user) {
      if (addMoneyOverlay) { addMoneyOverlay.classList.remove('hidden'); addMoneyOverlay.classList.add('open'); }
      if (addMoneyUserName) addMoneyUserName.value = user.email;
      if (addMoneyCurrentBalance) addMoneyCurrentBalance.value = '₹' + Number(user.balance || 0).toLocaleString('en-IN', {minimumFractionDigits:2});
      if (addMoneyAmount) addMoneyAmount.value = '';
      if (addMoneyDescription) addMoneyDescription.value = '';
      selectedUserEmail = user.email;
      selectedUserCurrentBalance = user.balance;
    }

    if (cancelAddMoney && addMoneyOverlay) {
      cancelAddMoney.addEventListener('click', () => {
        addMoneyOverlay.classList.remove('open');
        addMoneyOverlay.classList.add('hidden');
      });
    }

    if (confirmAddMoney && addMoneyOverlay) {
      confirmAddMoney.addEventListener('click', async () => {
        const amt = parseFloat(addMoneyAmount.value);
        if (isNaN(amt) || amt <= 0) {
          alert('Please enter a valid amount');
          return;
        }
        const description = (addMoneyDescription?.value || '').trim() || 'Admin credit';
        const { error } = await window.supabase.rpc('admin_adjust_user_balance', {
          target_email: selectedUserEmail,
          p_amount: amt,
          p_description: description,
          p_operation: 'add'
        });
        if (error) {
          alert(error.message);
          return;
        }
        alert('₹' + amt.toLocaleString('en-IN') + ' added to ' + selectedUserEmail);
        addMoneyOverlay.classList.remove('open');
        addMoneyOverlay.classList.add('hidden');
        await renderUsersList();
      });
    }
  }

  // ---------- Admin user balance removal and game history ----------
  const removeMoneyOverlay = document.getElementById('removeMoneyToUserOverlay');
  const removeMoneyUserName = document.getElementById('removeMoneyUserName');
  const removeMoneyCurrentBalance = document.getElementById('removeMoneyCurrentBalance');
  const removeMoneyAmount = document.getElementById('removeMoneyAmount');
  const removeMoneyDescription = document.getElementById('removeMoneyDescription');
  document.getElementById('cancelRemoveMoney')?.addEventListener('click', () => { removeMoneyOverlay?.classList.remove('open'); removeMoneyOverlay?.classList.add('hidden'); });

  function openRemoveMoneyToUser(user) {
    if (!removeMoneyOverlay) return;
    removeMoneyUserName.value = user.email;
    removeMoneyCurrentBalance.value = '₹' + Number(user.balance || 0).toLocaleString('en-IN', {minimumFractionDigits:2});
    removeMoneyAmount.value = '';
    removeMoneyDescription.value = '';
    selectedUserEmail = user.email;
    selectedUserCurrentBalance = Number(user.balance || 0);
    removeMoneyOverlay.classList.remove('hidden');
    removeMoneyOverlay.classList.add('open');
  }

  document.getElementById('confirmRemoveMoney')?.addEventListener('click', async () => {
    const amount = Number(removeMoneyAmount?.value);
    if (!Number.isFinite(amount) || amount <= 0) return alert('Enter a valid amount greater than zero.');
    if (amount > selectedUserCurrentBalance) return alert('Insufficient user balance.');
    const description = (removeMoneyDescription?.value || '').trim() || 'Admin debit';
    const button = document.getElementById('confirmRemoveMoney');
    button.disabled = true; button.textContent = 'Processing...';
    try {
      const { error } = await window.supabase.rpc('admin_adjust_user_balance', {
        target_email: selectedUserEmail, p_amount: amount,
        p_description: description, p_operation: 'remove'
      });
      if (error) throw error;
      alert('₹' + amount.toLocaleString('en-IN') + ' removed from ' + selectedUserEmail);
      removeMoneyOverlay.classList.remove('open');
      removeMoneyOverlay.classList.add('hidden');
      if (typeof window.renderUsersList === 'function') {
        await window.renderUsersList();
      }
    } catch (err) { alert('Could not remove balance: ' + err.message); }
    finally { button.disabled = false; button.textContent = 'Remove Balance'; }
  });

  const gameHistoryOverlay = document.getElementById('userGameHistoryOverlay');
  const gameHistoryContent = document.getElementById('userGameHistoryContent');
  const gameHistoryTitle = document.getElementById('userGameHistoryTitle');
  const gameHistoryEmail = document.getElementById('userGameHistoryEmail');
  document.getElementById('closeUserGameHistory')?.addEventListener('click', () => { gameHistoryOverlay?.classList.add('hidden'); });

  async function openUserGameHistory(user) {
    if (!gameHistoryOverlay || !gameHistoryContent) return;
    gameHistoryEmail.textContent = user.email;
    gameHistoryTitle.textContent = 'Game History';
    gameHistoryContent.innerHTML = '<p class="text-muted">Loading coins...</p>';
    gameHistoryOverlay.classList.remove('hidden');
    const { data: coins, error } = await window.supabase.from('coins').select('id,name,symbol,logo_url').order('name');
    if (error) { gameHistoryContent.innerHTML = '<p class="text-muted">Could not load coins: ' + safeText(error.message) + '</p>'; return; }
    if (!coins?.length) { gameHistoryContent.innerHTML = '<p class="text-muted">No coins available.</p>'; return; }
    gameHistoryContent.innerHTML = coins.map(coin => `
      <button type="button" class="user-game-coin" data-symbol="${safeText(coin.symbol)}" data-name="${safeText(coin.name)}">
        ${coin.logo_url ? `<img src="${safeText(coin.logo_url)}" alt="" class="coin-logo">` : ''}
        <span>${safeText(coin.name)} <small class="text-muted">${safeText(coin.symbol)}</small></span><span>›</span>
      </button>`).join('');
    gameHistoryContent.querySelectorAll('.user-game-coin').forEach(button => button.addEventListener('click', () => {
      loadUserCoinGameHistory(user.id, button.dataset.symbol, button.dataset.name, user.email);
    }));
  }

  async function loadUserCoinGameHistory(userId, symbol, name, email) {
    gameHistoryTitle.textContent = name + ' — Game History';
    gameHistoryEmail.textContent = email;
    gameHistoryContent.innerHTML = '<p class="text-muted">Loading game history...</p>';
    const { data, error } = await window.supabase.rpc('admin_get_user_game_history', {
      target_symbol: symbol, target_user_id: userId
    });
    if (error) { gameHistoryContent.innerHTML = '<p class="text-muted">Could not load game history: ' + safeText(error.message) + '</p><button class="btn btn-outline" id="backToGameCoins">Back to coins</button>'; }
    else if (!data?.length) gameHistoryContent.innerHTML = '<p class="text-muted">No bets for this coin.</p><button class="btn btn-outline" id="backToGameCoins">Back to coins</button>';
    else gameHistoryContent.innerHTML = `<button class="btn btn-outline" id="backToGameCoins">← Back to coins</button>` + data.map(bet => {
      const date = bet.placed_at ? new Date(bet.placed_at).toLocaleString('en-IN', {dateStyle:'medium',timeStyle:'short'}) : '';
      const rawStatus = String(bet.status || 'pending').toLowerCase();
      const status = rawStatus === 'lost' ? 'LOSS' : rawStatus === 'won' ? 'WIN' : rawStatus.toUpperCase();
      const betAmount = Number(bet.amount || 0);
      const payout = Number(bet.payout || 0);
      // A losing bet has no payout; show the stake as the loss rather than ₹0.
      const isLoss = rawStatus === 'lost' || rawStatus === 'loss';
      const displayAmount = isLoss ? betAmount : payout;
      const amountPrefix = isLoss ? '-' : payout > 0 ? '+' : '';
      const amountClass = isLoss ? 'debit' : payout > 0 ? 'credit' : 'debit';
      return `<div class="tx-item"><div class="tx-meta"><div class="tx-name">#${safeText(bet.trade_no)} · ${safeText(bet.colour)} · ${safeText(status)}</div><div class="tx-time">Bet ₹${betAmount.toLocaleString('en-IN')} · Result ${safeText(bet.winning_colour || 'Pending')} · ${safeText(date)}</div></div><div class="tx-amount ${amountClass}">${amountPrefix}₹${displayAmount.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2})}</div></div>`;
    }).join('');
    document.getElementById('backToGameCoins')?.addEventListener('click', () => openUserGameHistory({id:userId,email}));
  }

  // ---------- Wallet: Min/Max limits & History ----------
  if (page === 'wallet.html') {
    // Min/Max deposit & withdrawal limits
    const minDepositInput = document.getElementById('minDepositInput');
    const maxDepositInput = document.getElementById('maxDepositInput');
    const minWithdrawInput = document.getElementById('minWithdrawInput');
    const maxWithdrawInput = document.getElementById('maxWithdrawInput');
    const maxWithdrawWeekInput = document.getElementById('maxWithdrawWeekInput');
    const currentWeekWithdrawInput = document.getElementById('currentWeekWithdrawInput');
    
// Load limits saved by Admin
const walletLimits = loadWalletLimits();
    if (minDepositInput) minDepositInput.value = walletLimits.minDeposit;
    if (maxDepositInput) maxDepositInput.value = walletLimits.maxDeposit;
    if (minWithdrawInput) minWithdrawInput.value = walletLimits.minWithdraw;
    if (maxWithdrawInput) maxWithdrawInput.value = walletLimits.maxWithdraw;
    if (maxWithdrawWeekInput) maxWithdrawWeekInput.value = walletLimits.maxWithdrawPerWeek;
    if (currentWeekWithdrawInput) currentWeekWithdrawInput.value = walletLimits.currentWeekWithdrawn;

   
        await renderWalletHistory(document.getElementById('txList'));
  }

  // Highlight active bottom nav based on current page
  document.querySelectorAll(".bottom-nav .nav-item").forEach((item) => {
    const href = item.getAttribute("href");
    if (href === page) item.classList.add("active");
    else item.classList.remove("active");
  });
});
// ---------- Transaction history helpers ----------
function safeText(value) {
  const div = document.createElement('div');
  div.textContent = value == null ? '' : String(value);
  return div.innerHTML;
}

function txRowHtml(tx) {
  const type = String(tx.type || '');
  // These transaction types add money to the user's wallet.
  const isCredit = ['deposit', 'referral_bonus', 'referral_commission'].includes(type.toLowerCase());
  const when = tx.created_at
    ? new Date(tx.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    : '';
  // Custom admin description (e.g. Bonus, Fine, Referral) is the transaction title.
  // Do not repeat it after the date/status.
  const defaultLabel = type.charAt(0).toUpperCase() + type.slice(1);
  const label = String(tx.description || '').trim() || defaultLabel;
  const amount = Number(tx.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });
  return `
    <div class="tx-item">
      <div class="tx-meta">
        <div class="tx-name">${safeText(label)}</div>
        <div class="tx-time">${safeText(when)} · ${safeText(tx.status || '')}</div>
      </div>
      <div class="tx-amount ${isCredit ? 'credit' : 'debit'}">${isCredit ? '+' : '-'}₹${amount}</div>
    </div>`;
}

async function renderWalletHistory(el) {
  if (!el) return;
  if (!currentUser) {
    el.innerHTML = '<p class="text-muted">Login to see your transactions.</p>';
    return;
  }
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .eq('user_id', currentUser.id)
    .eq('is_hidden', false)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) {
    console.error('Transactions error:', error);
    el.innerHTML = '<p class="text-muted">Unable to load transactions: ' + safeText(error.message) + '</p>';
    return;
  }
  el.innerHTML = data.length
    ? data.map(txRowHtml).join('')
    : '<p class="text-muted">No transactions yet.</p>';
}

function adminTxRowHtml(tx) {
  const type = String(tx.type || '');
  // Keep admin transaction history consistent with the wallet history.
  const isCredit = ['deposit', 'referral_bonus', 'referral_commission'].includes(type.toLowerCase());
  const when = tx.created_at
    ? new Date(tx.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    : '';
  const label = String(tx.description || '').trim() || (type ? type.charAt(0).toUpperCase() + type.slice(1) : 'Transaction');
  const amount = Number(tx.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });
  const hidden = tx.is_hidden === true;
  return `
    <div class="tx-item admin-tx-item ${hidden ? 'admin-tx-hidden' : ''}" data-tx-id="${safeText(tx.id)}">
      <div class="tx-meta">
        <div class="tx-name">${safeText(label)} ${hidden ? '<span class="tx-hidden-badge">Hidden</span>' : ''}</div>
        <div class="tx-time">${safeText(when)} · ${safeText(tx.status || '')} · ${safeText(type)}</div>
      </div>
      <div class="tx-amount ${isCredit ? 'credit' : 'debit'}">${isCredit ? '+' : '-'}₹${amount}</div>
      <button type="button" class="admin-tx-menu-btn" aria-label="Transaction options" data-tx-menu="${safeText(tx.id)}">⋮</button>
    </div>`;
}

async function openUserHistory(email) {
  const overlay = document.getElementById('userHistoryOverlay');
  const list = document.getElementById('userHistoryList');
  const emailEl = document.getElementById('userHistoryEmail');
  if (!overlay || !list) return;
  if (emailEl) emailEl.textContent = email;
  list.innerHTML = '<p class="text-muted">Loading...</p>';
  overlay.classList.remove('hidden');
  const { data, error } = await window.supabase.rpc('admin_get_user_transactions_manage', { target_email: email });
  if (error) {
    list.innerHTML = '<p class="text-muted">Unable to load history: ' + safeText(error.message) + '</p>';
    return;
  }
  const rows = (data || []).slice().sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  window.__adminHistoryRows = rows;
  list.innerHTML = rows.length ? rows.map(adminTxRowHtml).join('') : '<p class="text-muted">No transactions yet.</p>';
  list.dataset.email = email;
}

// Per-transaction admin menu and actions.
document.getElementById('userHistoryList')?.addEventListener('click', async (event) => {
  const menuButton = event.target.closest('[data-tx-menu]');
  if (!menuButton) return;
  event.stopPropagation();
  document.getElementById('adminTxDropdown')?.remove();
  const row = menuButton.closest('[data-tx-id]');
  if (!row) return;
  const dropdown = document.createElement('div');
  dropdown.id = 'adminTxDropdown';
  dropdown.className = 'admin-tx-dropdown';
  const hidden = row.classList.contains('admin-tx-hidden');
  dropdown.innerHTML = `
    <button type="button" data-action="edit">Edit</button>
    <button type="button" data-action="remove">Remove</button>
    <button type="button" data-action="hide">${hidden ? 'Unhide' : 'Hide'}</button>`;
  const rect = menuButton.getBoundingClientRect();
  dropdown.style.position = 'fixed';
  dropdown.style.left = Math.max(8, rect.right - 145) + 'px';
  dropdown.style.top = Math.min(window.innerHeight - 130, rect.bottom + 4) + 'px';
  dropdown.style.zIndex = '10020';
  document.body.appendChild(dropdown);
  dropdown.addEventListener('click', async (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    dropdown.remove();
    const txId = row.dataset.txId;
    const txEmail = document.getElementById('userHistoryList')?.dataset.email;
    const tx = (window.__adminHistoryRows || []).find(item => String(item.id) === String(txId));
    if (action === 'edit') {
      if (!tx) {
        alert('Transaction details are unavailable. Please reload the history.');
        return;
      }
      openAdminTransactionEditor(tx);
    } else if (action === 'remove') {
      if (!confirm('Permanently remove this transaction? The corresponding wallet balance change will also be reversed.')) return;
      const { error } = await window.supabase.rpc('admin_delete_user_transaction', { p_transaction_id: String(txId) });
      if (error) { alert('Could not remove transaction: ' + error.message); return; }
      await openUserHistory(txEmail);
      if (typeof window.renderUsersList === 'function') await window.renderUsersList();
    } else if (action === 'hide') {
      const { error } = await window.supabase.rpc('admin_toggle_user_transaction_hidden', { p_transaction_id: String(txId) });
      if (error) { alert('Could not change visibility: ' + error.message); return; }
      await openUserHistory(txEmail);
    }
  });
  setTimeout(() => {
    const close = (e) => {
      if (!dropdown.contains(e.target) && e.target !== menuButton) {
        dropdown.remove();
        document.removeEventListener('click', close);
      }
    };
    document.addEventListener('click', close);
  }, 0);
});

function openAdminTransactionEditor(tx) {
  const modal = document.getElementById('adminTxEditOverlay');
  if (!modal) { alert('Transaction editor is missing from admin.html.'); return; }
  document.getElementById('adminTxEditId').value = String(tx.id);
  document.getElementById('adminTxEditAmount').value = Number(tx.amount || 0);
  document.getElementById('adminTxEditDescription').value = tx.description || '';
  const date = tx.created_at ? new Date(tx.created_at) : new Date();
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  document.getElementById('adminTxEditDateTime').value = local;
  document.getElementById('adminTxEditType').textContent = String(tx.type || 'Transaction');
  modal.classList.remove('hidden');
}

document.getElementById('cancelAdminTxEdit')?.addEventListener('click', () => {
  document.getElementById('adminTxEditOverlay')?.classList.add('hidden');
});
document.getElementById('adminTxEditForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const id = document.getElementById('adminTxEditId').value;
  const amount = Number(document.getElementById('adminTxEditAmount').value);
  const description = document.getElementById('adminTxEditDescription').value.trim();
  const dateValue = document.getElementById('adminTxEditDateTime').value;
  if (!Number.isFinite(amount) || amount <= 0) { alert('Enter a valid amount greater than zero.'); return; }
  if (!dateValue) { alert('Choose a valid date and time.'); return; }
  const button = document.getElementById('saveAdminTxEdit');
  button.disabled = true;
  button.textContent = 'Saving...';
  try {
    const { error } = await window.supabase.rpc('admin_edit_user_transaction', {
      p_transaction_id: String(id),
      p_amount: amount,
      p_description: description,
      p_created_at: new Date(dateValue).toISOString()
    });
    if (error) throw error;
    document.getElementById('adminTxEditOverlay').classList.add('hidden');
    const email = document.getElementById('userHistoryList')?.dataset.email;
    if (email) await openUserHistory(email);
    if (typeof window.renderUsersList === 'function') await window.renderUsersList();
    alert('Transaction updated and wallet balance adjusted successfully.');
  } catch (error) {
    alert('Could not update transaction: ' + error.message);
  } finally {
    button.disabled = false;
    button.textContent = 'Save Changes';
  }
});

// ---------- Admin: Live preview ----------
;(() => {
  if (!document.getElementById('livePreviewOverlay')) return; // admin page only
  const $ = id => document.getElementById(id);
  const overlay = $('livePreviewOverlay'), body = $('livePreviewBody'), title = $('livePreviewTitle'), back = $('livePreviewBack');
  const names = { red: 'Red', blue: 'Blue', green: 'Green' };
  const hex = { red: '#e53935', blue: '#2864e8', green: '#13a35b' };
  let timer = null, run = 0;

  const money = n => '₹' + Number(n || 0).toLocaleString('en-IN');
  const note = text => { const p = document.createElement('p'); p.className = 'text-muted'; p.textContent = text; body.replaceChildren(p); };
  const stop = () => { run++; clearTimeout(timer); };

  async function roundInfo(symbol) {
    const { data, error } = await supabase.rpc('get_coin_round_state', { p_symbol: symbol });
    if (error) throw error;
    const serverNow = new Date(data.server_now).getTime();
    return { since: data.session_start, first: Number(data.starting_trade_no), round: Number(data.trade_no),
      left: Math.max(0, Math.ceil((new Date(data.round_ends_at).getTime()-serverNow)/1000)), history: data.history || [] };
  }

  async function showCoins() {
    stop(); const mine = run;
    title.textContent = 'Live preview'; back.classList.add('hidden'); note('Loading coins...');
    const { data, error } = await supabase.from('coins').select('name,symbol,id,logo_url').order('name');
    if (mine !== run) return;
    if (error) return note('Could not load coins: ' + error.message);
    if (!data.length) return note('No coins yet. Add one in Manage Coins.');
    body.replaceChildren(...data.map(coin => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'user-game-coin';
      const img = document.createElement('img'); img.className = 'coin-logo'; img.src = coin.logo_url || ''; img.alt = '';
      const label = document.createElement('span'); label.textContent = `${coin.name} (${coin.symbol})`;
      b.append(img, label); b.onclick = () => openCoin(coin); return b;
    }));
  }

  async function openCoin(coin) {
    stop(); const mine = run;
    title.textContent = coin.name; back.classList.remove('hidden'); note('Loading bets...');
    async function refresh() {
      try {
        const info = await roundInfo(coin.symbol);
        const { data, error } = await supabase.rpc('admin_live_bets', { p_symbol: coin.symbol, p_since: info.since });
        if (mine !== run) return;
        if (error) note('Could not load bets: ' + error.message);
        else render(coin.symbol, info, data || []);
      } catch (err) { if (mine === run) note('Could not load server round: ' + err.message); }
      timer = setTimeout(refresh, 2000);
    }
    refresh();
  }

  function render(symbol, info, rows) {
    const sum = (round, colour) => rows.filter(r => Number(r.trade_no) === round && r.colour === colour)
      .reduce((a, r) => a + Number(r.total), 0);
    const count = (round, colour) => rows.filter(r => Number(r.trade_no) === round && r.colour === colour)
      .reduce((a, r) => a + Number(r.bets), 0);
    const cards = Object.keys(names).map(c => `<div class="lp-card" style="background:${hex[c]}">
      <span>${names[c]}</span><strong>${money(sum(info.round, c))}</strong><small>${count(info.round, c)} bets</small></div>`).join('');
    let history = '';
    for (const item of (info.history || []).slice().reverse().slice(0,50)) {
      const r = Number(item.trade_no), w = item.winning_colour;
      const all = Object.keys(names).reduce((a, c) => a + sum(r, c), 0);
      history += `<div class="lp-row"><span>${r}</span><b style="color:${hex[w]}">${names[w] || '—'}</b><span>${money(sum(r, w))}</span><span>${money(all)}</span></div>`;
    }
    const scroll = body.parentElement.scrollTop;
    body.innerHTML = `<p>Trade <b>${info.round}</b>, ${info.left}s left</p><div class="lp-cards">${cards}</div>
      <h3>History of wins</h3><div class="lp-row lp-head"><span>Trade</span><span>Winner</span><span>On winner</span><span>Total bet</span></div>
      ${history || '<p class="text-muted">No finished rounds yet.</p>'}`;
    body.parentElement.scrollTop = scroll;
  }

  $('adminLivePreview').onclick = () => { overlay.classList.remove('hidden'); showCoins(); };
  back.onclick = showCoins;
  $('closeLivePreview').onclick = () => { stop(); overlay.classList.add('hidden'); };
})();
