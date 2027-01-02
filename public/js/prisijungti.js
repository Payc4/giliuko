// Login, "forgot my password", and setting a new password from the emailed link.
(() => {
  const { $, api, form } = GM, params = new URLSearchParams(location.search)
  const next = ['paskyra', 'klausimynas', 'pokalbis', 'veiklos'].includes(params.get('toliau')) ? '/' + params.get('toliau') : ''
  form($('#login'), async f => {
    if (!f.email.value.trim() || !f.password.value) throw new Error('Įrašykite el. paštą ir slaptažodį.')
    const out = await api('/api/prisijungti', { email: f.email.value, password: f.password.value })
    location.href = next || (out.children ? '/pokalbis' : '/klausimynas')
  })
  form($('#forgot'), async f => {
    await api('/api/pamirsau', { email: f.email.value })
    return 'Jei šiuo adresu buvo pirkta, nuorodą jau išsiuntėme. Patikrinkite ir „Spam“ aplanką.'
  })
  document.querySelectorAll('[data-show]').forEach(b => b.addEventListener('click', () => {
    for (const id of ['login', 'forgot']) $('#' + id).hidden = id !== b.dataset.show
    const to = $('#' + b.dataset.show), from = $(b.dataset.show === 'login' ? '#forgot' : '#login')
    to.email.value ||= from.email.value; to.email.focus()
  }))
  if (location.hash === '#pamirsau') $('[data-show=forgot]')?.click()
  const code = params.get('kodas')
  if ($('#reset')) history.replaceState(null, '', '/slaptazodis') // the one-time code doesn't stay in the address bar
  form($('#reset'), async f => { await api('/api/slaptazodis', { code, password: f.password.value }); location.href = '/paskyra' })
  $('[data-reveal]')?.addEventListener('change', e => { $('#reset').password.type = e.target.checked ? 'text' : 'password' })
})()
