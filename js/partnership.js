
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
    .ref-overlay{position:fixed;inset:0;z-index:12000;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:16px}
    .ref-overlay.hidden{display:none}.ref-panel{background:var(--card-bg,#171b24);color:var(--text,#fff);border:1px solid rgba(255,255,255,.12);border-radius:16px;width:min(560px,100%);max-height:85vh;overflow:auto;padding:22px;box-shadow:0 20px 70px #0008}
    .ref-panel h2{margin:0 0 16px}.ref-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px 0;border-bottom:1px solid rgba(255,255,255,.1)}
    .ref-row small{display:block;opacity:.7;margin-top:4px}.ref-menu{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
    .ref-menu button,.ref-panel button{cursor:pointer}.ref-partner-list{max-height:55vh;overflow:auto}
    .ref-muted{opacity:.7;font-size:13px}.ref-close{float:right;border:0;background:transparent;color:inherit;font-size:24px}
    .partnership-trade-disabled{filter:blur(2px);opacity:.45;pointer-events:none!important}
    .partner-notice{padding:12px;border:1px solid #d69e36;border-radius:10px;margin:12px 0;background:rgba(214,158,54,.1)}
    @media(max-width:520px){.balance-card{padding-right:125px!important}.ref-code-wrap{right:12px;top:14px}.ref-code-btn{font-size:12px;padding:7px}}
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
          const code = prompt('Enter a partnership referral code:');
          if (!code) return;
          try {
            await rpc('apply_partnership_referral', { p_code: code.trim() });
            alert('Partnership referral code applied successfully.');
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
      <p class="ref-muted">Commission is credited to the partner's wallet after a referred user's deposit completes.</p>
      <label class="form-label">Commission percentage</label>
      <input class="form-input" id="partnerCommissionValue" type="number" min="0" max="100" step="0.01" placeholder="5">
      <button class="btn btn-primary mt-16" id="savePartnerCommission">Save commission</button>`);
    const historyOverlay = overlay('partnerHistoryOverlay', 'Partner Transaction History', `<div id="partnerHistoryList">Loading…</div>`);
    const customOverlay = overlay('partnerCustomCodeOverlay', 'Custom Partner Code', `
      <label class="form-label">10-digit referral code</label>
      <input class="form-input" id="partnerCustomCodeValue" inputmode="numeric" maxlength="10" placeholder="10 digits">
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
        document.getElementById('partnerCommissionValue').value = Number(d);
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
          selectedPartnerId = b.dataset.partnerId;
          const menu = document.createElement('div');
          menu.className = 'ref-menu';
          menu.innerHTML = `<button class="btn btn-outline" data-pa="history">View History</button><button class="btn btn-outline" data-pa="code">Custom Code</button><button class="btn btn-outline" data-pa="remove">Remove</button>`;
          b.parentElement.appendChild(menu);
          menu.querySelector('[data-pa="history"]').onclick = async () => {
            menu.remove(); show(historyOverlay);
            const hist = document.getElementById('partnerHistoryList'); hist.textContent = 'Loading…';
            try {
              const tx = await rpc('admin_partner_history', { p_partner_id: selectedPartnerId });
              hist.innerHTML = tx.length ? tx.map(t => `<div class="ref-row"><div><strong>${esc(t.type)}</strong><small>${new Date(t.created_at).toLocaleString()}</small></div><strong>${money(t.amount)}</strong></div>`).join('') : 'No transactions found.';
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
      if (!Number.isFinite(value) || value < 0 || value > 100) return alert('Enter a percentage between 0 and 100.');
      try { await rpc('admin_set_partnership_commission', { p_percent: value }); alert('Commission updated.'); commissionOverlay.classList.add('hidden'); }
      catch(e) { alert(e.message); }
    });
    document.getElementById('savePartnerCustomCode').addEventListener('click', async () => {
      const code = document.getElementById('partnerCustomCodeValue').value.trim();
      if (!/^\d{10}$/.test(code)) return alert('Enter exactly 10 digits.');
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

  // Partnership trade lock: hide/disable trading controls for partner accounts.
  async function applyPartnerTradeLock() {
    if (!document.querySelector('.coin-grid') && !document.getElementById('coinDetailOverlay')) return;
    const user = await getUser();
    if (!user) return;
    try {
      const profile = await rpc('get_my_referral_profile');
      const p = Array.isArray(profile) ? profile[0] : profile;
      if (!p?.is_partner) return;
      const notice = document.createElement('div');
      notice.className = 'partner-notice';
      notice.textContent = "This account is a partnership account. You can't trade with a partnership account.";
      const host = document.querySelector('.coin-grid')?.parentElement || document.querySelector('.coin-detail-content') || document.body;
      host.prepend(notice);
      document.querySelectorAll('.coin-card, .trade-btn, .bet-btn, [data-bet-colour], #placeBetBtn').forEach(el => {
        el.classList.add('partnership-trade-disabled');
        el.setAttribute('aria-disabled','true');
        el.addEventListener('click', e => { e.preventDefault(); e.stopImmediatePropagation(); alert("This account is a partnership account. You can't trade with a partnership account."); }, true);
      });
    } catch(e) { console.warn('Partner trade lock:', e); }
  }

  document.addEventListener('DOMContentLoaded', () => {
    setupWallet();
    applyPartnerTradeLock();
  });
})();
