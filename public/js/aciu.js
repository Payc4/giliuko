// Thank-you page: if this browser holds a finished quiz, the next step is moving it into the new account.
(() => {
  let d; try { d = JSON.parse(localStorage.getItem('gm-quiz')) } catch {}
  const box = document.querySelector('.next'), a = box?.querySelector('a')
  if (!d?.done || !a || !a.getAttribute('href').startsWith('/klausimynas')) return
  box.querySelector('h2').textContent = 'Jūsų klausimyno atsakymai laukia'
  a.textContent = 'Perkelti atsakymus į paskyrą'
  box.querySelector('p').textContent = 'Vienu paspaudimu išsaugokite juos savo paskyroje, pildyti iš naujo nereikia.' + (box.hasAttribute('data-mail') ? ' Slaptažodį atsiuntėme el. paštu.' : '')
})()
