// "Are you sure?" bubble for pages outside the dashboard (My visits, time clock): same look as the dashboard's.
// confirmBox(title, text, okLabel) resolves true for the main button, false for Cancel, Esc or a tap outside.
export function confirmBox(title, text, ok = 'Yes') {
  return new Promise(done => {
    const back = document.activeElement, box = document.createElement('div');
    box.className = 'rb-confirm';
    box.innerHTML = `<div class="rbc-card" role="alertdialog" aria-modal="true" aria-labelledby="rbc-t" aria-describedby="rbc-b"><h2 id="rbc-t"></h2><p id="rbc-b"></p><div class="rbc-f"><button type="button" class="btn btn-ghost" data-rbc="no">Cancel</button><button type="button" class="btn btn-primary" data-rbc="yes"></button></div></div>`;
    box.querySelector('#rbc-t').textContent = title; box.querySelector('#rbc-b').textContent = text; box.querySelector('[data-rbc=yes]').textContent = ok;
    const close = yes => { box.remove(); document.documentElement.classList.remove('rbc-on'); if (back && back.isConnected) back.focus({ preventScroll: true }); done(yes); };
    box.addEventListener('click', e => { const b = e.target.closest('[data-rbc]'); if (b) close(b.dataset.rbc === 'yes'); else if (e.target === box) close(false); });
    box.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); close(false); }
      if (e.key === 'Tab') { const f = [...box.querySelectorAll('button')], i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); }
    });
    document.body.appendChild(box); document.documentElement.classList.add('rbc-on'); box.querySelector('[data-rbc=yes]').focus();
  });
}
