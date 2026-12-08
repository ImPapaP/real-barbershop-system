// Dashboard · Payments & tax (Shop setup): what each payment method costs, who pays that fee, and VAT.
//  - policy.payFees: { GCash: { pct, fixed, client }, Card: {...} }. Saved on every sale (sale.fees, sale.feeTotal) so
//    Income & expenses shows what the shop really kept. A method set to "client pays" adds the fee to the bill.
//  - shop.taxType: 'nonvat' (default) or 'vat'. VAT shops get VATable / VAT-exempt / VAT lines on every receipt;
//    sales to seniors and PWDs are VAT-exempt (the 20% comes off the price without VAT).
import { esc } from '../shared.js';
import { FORM, METHODS } from './state.js';
import { field, info, money, num, pol, round2, toast } from './core.js';
import { saveInfo } from './forms.js';
import { ONLINE_FEES } from './calc.js';
import { logAct } from './access.js';

const SUGGEST = { GCash: 'e.g. 0 (personal GCash) or 2.23', Maya: 'e.g. 0 or 1.79', Card: 'e.g. 3.125', 'Bank transfer': 'usually 0' };
export function payTaxPanel() {
  const rates = pol().payFees || {}, tax = (info().shop || {}).taxType === 'vat' ? 'vat' : 'nonvat';
  const ON = { gcash: 'GCash', paymaya: 'Maya', card: 'Card', qrph: 'QR Ph', grab_pay: 'GrabPay' }, online = { ...ONLINE_FEES, ...(pol().onlineFees || {}) };
  return `<section class="panel"><div class="panel-h"><h2>Payments &amp; tax</h2></div>
    <form class="stack" data-form="payTax">
      <fieldset class="field"><legend>Fees at the shop</legend>
        <p class="muted small">If a payment method charges the shop (a card terminal, a GCash or Maya business account), type its fee. It’s saved on each sale, so Income &amp; expenses shows what the shop really kept. Leave 0 when it’s free.</p>
        <div class="tbl-wrap"><table class="tbl fee-tbl"><thead><tr><th>Method</th><th class="r">Fee %</th><th class="r">+ fixed (₱)</th><th>Who pays it</th></tr></thead><tbody>
        ${METHODS.filter(m => m !== 'Cash').map((m, i) => { const r = rates[m] || {}; return `<tr><td><b>${esc(m)}</b></td>
          <td class="r"><label class="sr" for="pf-p${i}">${esc(m)} fee percent</label><input id="pf-p${i}" name="pct_${esc(m)}" inputmode="decimal" value="${esc(r.pct ?? '')}" placeholder="${esc(SUGGEST[m] || '0')}" class="num-in"></td>
          <td class="r"><label class="sr" for="pf-f${i}">${esc(m)} fixed fee</label><input id="pf-f${i}" name="fixed_${esc(m)}" inputmode="decimal" value="${esc(r.fixed ?? '')}" placeholder="0" class="num-in"></td>
          <td><label class="sr" for="pf-c${i}">Who pays the ${esc(m)} fee</label><select id="pf-c${i}" name="client_${esc(m)}"><option value="">The shop</option><option value="1" ${r.client ? 'selected' : ''}>The client (added to the bill)</option></select></td></tr>`; }).join('')}
        </tbody></table></div>
      </fieldset>
      <details class="field"><summary>Online down payments (PayMongo)</summary>
        <p class="muted small">PayMongo takes its fee before paying out. These are its published rates, plus 12% VAT on the fee; they’re counted automatically for every down payment paid online. GCash screenshots sent straight to the shop’s number have no fee.</p>
        <ul class="muted small">${Object.entries(ON).map(([k, l]) => `<li>${esc(l)}: ${online[k].pct}%${online[k].fixed ? ` + ${money(online[k].fixed, 1)}` : ''}</li>`).join('')}</ul>
      </details>
      <fieldset class="field"><legend>Tax</legend>
        <label class="check"><input type="radio" name="taxType" value="nonvat" ${tax === 'nonvat' ? 'checked' : ''}> <span><b>Not VAT-registered</b> (non-VAT). Reports estimate the 3% percentage tax.</span></label>
        <label class="check"><input type="radio" name="taxType" value="vat" ${tax === 'vat' ? 'checked' : ''}> <span><b>VAT-registered.</b> Prices include 12% VAT. Receipts show VATable sales, VAT-exempt sales and the VAT; senior and PWD sales are VAT-exempt.</span></label>
        <p class="muted small">Check the shop’s BIR Certificate of Registration (Form 2303) under “Tax types”. This system helps with the numbers but doesn’t file anything with the BIR.</p>
      </fieldset>
      <div class="modal-f"><button class="btn btn-primary" type="submit">Save payments &amp; tax</button></div>
    </form></section>`;
}
Object.assign(FORM, {
  async payTax(f) {
    const fd = new FormData(f), payFees = {};
    for (const m of METHODS.filter(x => x !== 'Cash')) {
      const pct = round2(Math.max(0, Math.min(15, num(fd.get('pct_' + m))))), fixed = round2(Math.max(0, Math.min(500, num(fd.get('fixed_' + m))))), client = fd.get('client_' + m) === '1';
      if (pct || fixed) payFees[m] = { pct, fixed, client };
    }
    const taxType = fd.get('taxType') === 'vat' ? 'vat' : 'nonvat';
    if (await saveInfo({ shop: { ...info().shop, taxType }, policy: { ...(info().policy || {}), payFees } })) {
      logAct('settings', `Saved payments & tax: ${Object.keys(payFees).length ? Object.entries(payFees).map(([m, r]) => `${m} ${r.pct}%${r.fixed ? ' + ₱' + r.fixed : ''}${r.client ? ' (client pays)' : ''}`).join(', ') : 'no fees'} · ${taxType === 'vat' ? 'VAT-registered' : 'non-VAT'}`);
      toast('Payments & tax saved');
    }
  },
});
// Income & expenses: fees and tax for the period
export function taxPanel(s) {
  const vat = (info().shop || {}).taxType === 'vat', gross = round2(s.net + s.keptAmt);
  return `<section class="panel"><div class="panel-h"><h2>Fees &amp; tax</h2><a class="btn btn-sm btn-ghost" href="#setup">Settings</a></div><div class="totals" style="max-width:540px;font-size:14px">
    <div><span>Payment fees at the shop</span><span>${money(s.shopFees, 1)}</span></div>
    <div><span>PayMongo fees on online down payments</span><span>${money(s.onlineFees, 1)}</span></div>
    <div><b>Payment fees</b><b>${money(s.fees, 1)}</b></div>
    ${vat ? `<div style="border-top:1px solid var(--line-2);padding-top:8px"><span>VATable sales</span><span>${money(s.vatable, 1)}</span></div><div><span>VAT-exempt sales (seniors, PWDs)</span><span>${money(s.vatExempt, 1)}</span></div><div><b>Output VAT (12%)</b><b>${money(s.vat, 1)}</b></div>`
      : `<div style="border-top:1px solid var(--line-2);padding-top:8px"><span>Gross sales (tips aside)</span><span>${money(gross, 1)}</span></div><div><b>Percentage tax, 3% (estimate)</b><b>${money(round2(gross * 0.03), 1)}</b></div>`}
  </div><p class="muted small" style="margin-top:10px">${vat ? 'Output VAT is from receipts made while the shop is set as VAT-registered. Input VAT on purchases isn’t tracked here; your accountant files the VAT return.' : 'Non-VAT shops usually pay 3% percentage tax on gross sales, filed quarterly (BIR Form 2551Q). If the shop chose the 8% income tax option, there is no percentage tax. Ask your accountant.'}</p></section>`;
}
