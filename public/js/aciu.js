// Thank-you page: a quiz finished before buying is saved into the new account right away (if the buyer agreed),
// otherwise the next step is saving it with one tap.
(async () => {
  const box = document.querySelector('.next'), a = box?.querySelector('a'), d = GM.draft.load()
  if (!d?.done || !a) return
  const say = (title, text, button, href) => { box.querySelector('h2').textContent = title; box.querySelector('p').textContent = text; if (button) a.textContent = button; if (href) a.href = href }
  const mail = box.hasAttribute('data-mail') ? ' Slaptažodį atsiuntėme el. paštu.' : ''
  const child = await GM.adopt()
  if (child) return say('Klausimyno atsakymai išsaugoti', `${child.name}: atsakymai jau jūsų paskyroje.${a.getAttribute('href') === '/klausimynas' ? mail : ''}`, ...(box.hasAttribute('data-chat') ? ['Kalbėtis su Giliuku', '/pokalbis?vaikas=' + child.id] : ['Atidaryti paskyrą', '/paskyra']))
  if (a.getAttribute('href') !== '/klausimynas') return say('Jūsų klausimyno atsakymai laukia', 'Prisijunkite su savo įprastu slaptažodžiu, ir juos išsaugosite savo paskyroje.', 'Prisijungti', '/klausimynas')
  say('Jūsų klausimyno atsakymai laukia', 'Vienu paspaudimu išsaugokite juos savo paskyroje, pildyti iš naujo nereikia.' + mail, 'Perkelti atsakymus į paskyrą')
})()
