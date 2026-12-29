
/* Referral and Partnership Program UI.
   Database operations are implemented in partnership_system.sql. */
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
  const money = (v) => '₹' + Number(v || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
  const getUser = async () => {
    const { data } = await window.supabase.auth.getUser();
    return data?.user || null;
  };
  const rpc = async (name, args={}) => {
    const { data, error } = await window.supabase.rpc(name, args);
    if (error) throw error;
    return data;
  };
  const style = document.createElement('style');
  style.textContent = `
    .ref-code-wrap{position:absolute;right:18px;top:18px;text-align:right}
    .balance-card{position:relative;padding-right:150px!important;min-height:112px}
    .ref-code-label{font-size:11px;color:var(--text-muted,#8b95a5);display:block;margin-bottom:5px}
    .ref-code-btn{border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:inherit;border-radius:9px;padding:8px 10px;font-weight:700;letter-spacing:1.2px;cursor:pointer}
    /* Full-screen overlays, styled to match the site's light/blue theme. */
    .ref-overlay{position:fixed;inset:0;z-index:12000;background:#f3f6fb;display:flex;align-items:stretch;justify-content:stretch;padding:0;color:#17243b;}
    .ref-overlay.hidden{display:none}
    .ref-panel{box-sizing:border-box;background:#f7f9fd;color:#17243b;border:0;border-radius:0;width:100vw;height:100vh;height:100dvh;max-height:none;overflow:auto;padding:clamp(18px,4vw,34px);box-shadow:none;}
    .ref-panel h2{margin:4px 0 24px;color:#153b70;font-size:clamp(22px,4vw,30px);font-weight:750;}
    .ref-panel .ref-body{max-width:900px;margin:0 auto;padding-top:8px;}
    .ref-panel p,.ref-panel label,.ref-panel strong,.ref-panel small,.ref-panel div{color:inherit;}
    .ref-row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:16px 14px;margin:8px 0;background:#fff;border:1px solid #dce5f1;border-radius:12px;color:#17243b;box-shadow:0 2px 8px rgba(22,55,94,.05)}
    .ref-row small{display:block;color:#64748b!important;opacity:1;margin-top:5px;overflow-wrap:anywhere}
    .ref-menu{display:flex;gap:12px;flex-wrap:wrap;margin-top:18px;}
    .ref-menu button,.ref-panel button{cursor:pointer;}
    .ref-menu button{min-height:48px;padding:12px 20px;border-radius:10px;font-weight:650;}
    .ref-panel .btn-primary{background:#1769c2!important;border:1px solid #1769c2!important;color:#fff!important;}
    .ref-panel .btn-outline{background:#fff!important;border:1px solid #b9cbe0!important;color:#174a80!important;}
    .ref-panel .form-input{background:#fff!important;color:#17243b!important;border:1px solid #bdcde0!important;}
    .ref-partner-list{max-height:calc(100dvh - 150px);overflow:auto;padding:2px 4px 20px 0;}
    .ref-muted{color:#64748b!important;opacity:1;font-size:14px;}
    .ref-close{position:sticky;top:0;float:right;z-index:2;border:0;background:#e7eef8;color:#174a80;font-size:28px;line-height:1;width:44px;height:44px;border-radius:12px;}
    .gear-btn{flex:0 0 44px;width:44px;height:44px;border:1px solid #c6d5e7!important;border-radius:10px;background:#edf4fc!important;color:#174a80!important;font-size:20px;}
    .ref-row > div:first-child{min-width:0;overflow-wrap:anywhere;}
    .partnership-trade-disabled{filter:blur(2px);opacity:.45;cursor:not-allowed!important}
    .partner-notice{padding:12px;border:1px solid #d69e36;border-radius:10px;margin:12px 0;background:rgba(214,158,54,.1);color:#684600}
    @media(max-width:520px){.balance-card{padding-right:125px!important}.ref-code-wrap{right:12px;top:14px}.ref-code-btn{font-size:12px;padding:7px}.ref-panel{padding:16px}.ref-row{padding:13px 10px}.ref-menu{display:grid;grid-template-columns:1fr}.ref-menu button{width:100%}}
  `;
  document.head.appendChild(style);

  const overlay = (id, title, body) => {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id; el.className = 'ref-overlay hidden';
      el.innerHTML = `<div class="ref-panel"><button class="ref-close" type="button" aria-label="Close">×</button><h2>${title}</h2><div class="ref-body">${body}</div></div>`;
      el.addEventListener('click', e => { if (e.target === el || e.target.closest('.ref-close')) el.classList.add('hidden'); });
      document.body.appendChild(el);
    }
    return el;
  };
  const show = el => el.classList.remove('hidden');

  async function setupWallet() {
    const card = document.querySelector('.balance-card');
    if (!card) return;
    const wrap = document.createElement('div');
    wrap.className = 'ref-code-wrap';
    wrap.innerHTML = `<span class="ref-code-label">YOUR REFERRAL CODE</span><button type="button" class="ref-code-btn" id="myReferralCode">Loading…</button>`;
    card.appendChild(wrap);
    const user = await getUser();
    if (!user) { document.getElementById('myReferralCode').textContent = 'Sign in'; return; }
    try {
      let profile = await rpc('get_my_referral_profile');
      profile = Array.isArray(profile) ? profile[0] : profile;
      const btn = document.getElementById('myReferralCode');
      btn.textContent = profile?.referral_code || 'Unavailable';
      let holdTimer;
      const start = () => {
        clearTimeout(holdTimer);
        holdTimer = setTimeout(async () => {
          const code = prompt('Enter a referral code:');
          if (!code) return;
          try {
            await rpc('apply_partnership_referral', { p_code: code.trim() });
            alert('Referral code entered successfully.');
            const fresh = await rpc('get_my_referral_profile');
            const row = Array.isArray(fresh) ? fresh[0] : fresh;
            btn.textContent = row?.referral_code || 'Unavailable';
          } catch (e) { alert(e.message || 'Unable to apply referral code.'); }
        }, 650);
      };
      const stop = () => clearTimeout(holdTimer);
      btn.addEventListener('pointerdown', start);
      ['pointerup','pointerleave','pointercancel'].forEach(ev => btn.addEventListener(ev, stop));
      btn.addEventListener('contextmenu', e => e.preventDefault());
    } catch (e) {
      console.error('Referral profile:', e);
      document.getElementById('myReferralCode').textContent = 'Unavailable';
    }
  }

  const adminBtn = document.getElementById('adminReferralProgram');
  if (adminBtn) {
    const rootOverlay = overlay('refProgramOverlay', 'Referral Program', `
      <div class="ref-menu">
        <button class="btn btn-primary" id="openReferralFeature">Referral Program</button>
        <button class="btn btn-primary" id="openPartnershipFeature">Partnership Program</button>
      </div>`);
    const partnerOverlay = overlay('partnershipMenuOverlay', 'Partnership Program', `
      <div class="ref-menu">
        <button class="btn btn-primary" id="openManagePartners">Manage Partners</button>
        <button class="btn btn-primary" id="openPartnerCommission">Commission</button>
      </div>`);
    const listOverlay = overlay('managePartnersOverlay', 'Manage Partners', `<div id="partnersList" class="ref-partner-list">Loading…</div>`);
    const commissionOverlay = overlay('partnerCommissionOverlay', 'Partnership Commission', `
      <p class="ref-muted">Set the percentage credited to the partner and the bonus credited to the referred user when a deposit completes.</p>
      <label class="form-label">Partner commission (%)</label>
      <input class="form-input" id="partnerCommissionValue" type="number" min="0" max="100" step="0.01" placeholder="5">
      <label class="form-label mt-16">Referred user bonus (%)</label>
      <input class="form-input" id="userCommissionValue" type="number" min="0" max="100" step="0.01" placeholder="0">
      <small class="ref-muted">Example: 5% user bonus on a ₹100 deposit credits an extra ₹5 to the user's wallet.</small>
      <button class="btn btn-primary mt-16" id="savePartnerCommission">Save commissions</button>`);
    const historyOverlay = overlay('partnerHistoryOverlay', 'Partner Transaction History', `<div id="partnerHistoryList">Loading…</div>`);
    const customOverlay = overlay('partnerCustomCodeOverlay', 'Custom Partner Code', `
      <label class="form-label">Custom referral code (4–10 letters or numbers)</label>
      <input class="form-input" id="partnerCustomCodeValue" inputmode="text" minlength="4" maxlength="10" autocomplete="off" placeholder="Enter 4–10 letters or numbers">
      <button class="btn btn-primary mt-16" id="savePartnerCustomCode">Save code</button>`);
    let selectedPartnerId = null;

    adminBtn.addEventListener('click', () => show(rootOverlay));
    rootOverlay.querySelector('#openReferralFeature').addEventListener('click', () => {
      alert('Referral Program features will be added later.');
    });
    rootOverlay.querySelector('#openPartnershipFeature').addEventListener('click', () => { rootOverlay.classList.add('hidden'); show(partnerOverlay); });
    partnerOverlay.querySelector('#openManagePartners').addEventListener('click', async () => { partnerOverlay.classList.add('hidden'); show(listOverlay); await loadPartners(); });
    partnerOverlay.querySelector('#openPartnerCommission').addEventListener('click', async () => {
      partnerOverlay.classList.add('hidden'); show(commissionOverlay);
      try {
        const d = await rpc('admin_get_partnership_commission');
        const settings = Array.isArray(d) ? d[0] : d;
        document.getElementById('partnerCommissionValue').value = Number(settings?.partner_percent ?? settings ?? 0);
        document.getElementById('userCommissionValue').value = Number(settings?.user_percent ?? 0);
      } catch(e) { alert(e.message); }
    });
    async function loadPartners() {
      const box = document.getElementById('partnersList');
      box.textContent = 'Loading partners…';
      try {
        const rows = await rpc('admin_list_partners');
        if (!rows?.length) { box.textContent = 'No partners yet.'; return; }
        box.innerHTML = rows.map(p => `<div class="ref-row"><div><strong>${esc(p.email)}</strong><small>Code: ${esc(p.referral_code)} · Balance: ${money(p.balance)}</small></div><button class="gear-btn" data-partner-id="${esc(p.id)}">⚙</button></div>`).join('');
        box.querySelectorAll('[data-partner-id]').forEach(b => b.addEventListener('click', () => {
          const existingMenu = b.parentElement.querySelector('.partner-action-menu');
          if (existingMenu) {
            existingMenu.remove();
            return;
          }
          box.querySelectorAll('.partner-action-menu').forEach(menu => menu.remove());
          selectedPartnerId = b.dataset.partnerId;
          const menu = document.createElement('div');
          menu.className = 'ref-menu partner-action-menu';
          menu.innerHTML = `<button class="btn btn-outline" data-pa="history">View History</button><button class="btn btn-outline" data-pa="code">Custom Code</button><button class="btn btn-outline" data-pa="remove">Remove</button>`;
          b.parentElement.appendChild(menu);
          menu.querySelector('[data-pa="history"]').onclick = async () => {
            menu.remove(); show(historyOverlay);
            const hist = document.getElementById('partnerHistoryList'); hist.textContent = 'Loading…';
            try {
              const tx = await rpc('admin_partner_history', { p_partner_id: selectedPartnerId });
              hist.innerHTML = tx.length ? tx.map(t => `<div class="ref-row"><div><strong>${esc(t.description || t.type)}</strong><small>${esc(t.type)} · ${esc(t.status || "")} · ${new Date(t.created_at).toLocaleString()}</small></div><strong>${money(t.amount)}</strong></div>`).join('') : 'No transactions found.';
            } catch(e) { hist.textContent = e.message; }
          };
          menu.querySelector('[data-pa="code"]').onclick = () => {
            menu.remove(); document.getElementById('partnerCustomCodeValue').value = '';
            show(customOverlay);
          };
          menu.querySelector('[data-pa="remove"]').onclick = async () => {
            menu.remove();
            if (!confirm('Remove this account from the partnership program?')) return;
            try { await rpc('admin_remove_partner', { p_partner_id: selectedPartnerId }); await loadPartners(); }
            catch(e) { alert(e.message); }
          };
        }));
      } catch(e) { box.textContent = e.message || 'Unable to load partners.'; }
    }
    document.getElementById('savePartnerCommission').addEventListener('click', async () => {
      const value = Number(document.getElementById('partnerCommissionValue').value);
      const userValue = Number(document.getElementById('userCommissionValue').value);
      if (!Number.isFinite(value) || value < 0 || value > 100 || !Number.isFinite(userValue) || userValue < 0 || userValue > 100) return alert('Enter both percentages between 0 and 100.');
      try { await rpc('admin_set_partnership_commission', { p_percent: value, p_user_percent: userValue }); alert('Commissions updated.'); commissionOverlay.classList.add('hidden'); }
      catch(e) { alert(e.message); }
    });
    document.getElementById('savePartnerCustomCode').addEventListener('click', async () => {
      const code = document.getElementById('partnerCustomCodeValue').value.trim();
      if (!/^[A-Za-z0-9]{4,10}$/.test(code)) return alert('Use 4–10 letters or numbers, without spaces or symbols.');
      try { await rpc('admin_set_partner_code', { p_partner_id: selectedPartnerId, p_code: code }); alert('Partner code updated.'); customOverlay.classList.add('hidden'); await loadPartners(); }
      catch(e) { alert(e.message); }
    });
  }

  // Add "Partnership" to the existing Manage Users gear dropdown.
  document.addEventListener('click', async (event) => {
    const item = event.target.closest('.gear-dropdown-item');
    if (item?.dataset.action === 'partnership') {
      event.preventDefault();
      const email = item.dataset.userEmail;
      if (!email) return;
      if (!confirm(`Add ${email} to the partnership program?`)) return;
      try { await rpc('admin_add_partner', { p_email: email }); alert('Account added to the partnership program.'); window.renderUsersList?.(); }
      catch(e) { alert(e.message || 'Unable to add partner.'); }
    }
  });

  // Partnership accounts can use wallet deposits/withdrawals but cannot trade.
  async function applyPartnerTradeLock() {
    const user = await getUser();
    if (!user) return;
    try {
      const profile = await rpc('get_my_referral_profile');
      const p = Array.isArray(profile) ? profile[0] : profile;
      if (!p?.is_partner) return;

      const message = "This is a partnership account. You can't trade with this account.";
      const balanceCard = document.querySelector('.balance-card');
      if (balanceCard && !document.getElementById('partnershipWalletNotice')) {
        const notice = document.createElement('div');
        notice.id = 'partnershipWalletNotice';
        notice.className = 'partner-notice';
        notice.textContent = message;
        balanceCard.insertAdjacentElement('afterend', notice);
      }

      const tradeControls = document.querySelectorAll(
        '.coin-card, .trade-btn, .bet-btn, [data-bet-colour], #placeBetBtn, .coin-grid button, .coin-detail-content button'
      );
      tradeControls.forEach(el => {
        el.classList.add('partnership-trade-disabled');
        el.setAttribute('aria-disabled', 'true');
        el.addEventListener('click', e => {
          e.preventDefault();
          e.stopImmediatePropagation();
          alert(message);
        }, true);
      });
    } catch(e) { console.warn('Partner trade lock:', e); }
  }

  document.addEventListener('DOMContentLoaded', () => {
    setupWallet();
    applyPartnerTradeLock();
  });
})();
