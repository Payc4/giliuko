// Emails: the download link (with the login for a new account), and password reset links. SMTP comes from Coolify env vars; without SMTP the shop still works
// (the buyer downloads on the thank-you page) and email_status is 'off'.
import nodemailer from 'nodemailer'

const { SMTP_HOST, SMTP_PORT = '587', SMTP_USER, SMTP_PASS, SMTP_SECURE, MAIL_FROM, CONTACT_EMAIL } = process.env
const transport = SMTP_HOST ? nodemailer.createTransport({
  host: SMTP_HOST, port: Number(SMTP_PORT), secure: SMTP_SECURE === 'true' || SMTP_PORT === '465',
  connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
}) : null
export const mailReady = Boolean(transport)
if (!transport) console.warn('Email is OFF (set SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM to send download links)')
else console.log('Email is ON via', SMTP_HOST)

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

const btn = (url, text) => `<p style="margin:22px 0"><a href="${esc(url)}" style="display:inline-block;background:#7d8a5a;color:#fff;text-decoration:none;padding:13px 26px;border-radius:999px;font-weight:600">${text}</a></p>`
const para = (html, soft) => `<p style="font-family:Arial,sans-serif;font-size:${soft ? 14 : 15}px;line-height:1.6${soft ? ';color:#6e5b4a' : ''}">${html}</p>`
const reply = CONTACT_EMAIL ? para(`Klausimai? Tiesiog atsakykite į šį laišką arba rašykite ${esc(CONTACT_EMAIL)}.`, true) : ''

async function send(to, subject, text, title, html) {
  if (!transport) return 'off'
  try {
    await transport.sendMail({ from: MAIL_FROM || SMTP_USER, to, replyTo: CONTACT_EMAIL || undefined, subject, text,
      html: `<div style="font-family:Georgia,serif;background:#f7f1e3;padding:28px;color:#4a3b2f">
        <div style="max-width:520px;margin:0 auto;background:#fffdf7;border-radius:14px;padding:30px;border:1px solid #e3d8bf">
        <h1 style="font-weight:600;font-size:28px;margin:0 0 8px">${title}</h1>${html}${reply}</div></div>` })
    return 'sent'
  } catch (e) {
    console.error('email failed:', e.message)
    return 'failed'
  }
}

/** account: { url, password } for a new account, { url } when the buyer already has one, or nothing. */
export function sendLink(to, links, account) {
  const box = account?.password
    ? `<div style="margin:26px 0 8px;padding:18px 20px;background:#f4eedd;border-radius:12px">
        <p style="font-size:21px;font-weight:600;margin:0 0 6px">Jūsų paskyra</p>
        ${para('Sukūrėme jums paskyrą. Joje rasite knygelę, klausimyną apie vaiką ir Giliuką, DI pagalbininką, kuris atsako pagal jūsų vaiko amžių ir poreikius.')}
        <p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.8;margin:0">El. paštas: <b>${esc(to)}</b><br>Slaptažodis: <b style="font-family:Consolas,Menlo,monospace;font-size:17px;letter-spacing:1px">${esc(account.password)}</b></p>
        ${btn(account.url, 'Prisijungti')}
        ${para(`Slaptažodį bet kada galite pasikeisti paskyros nustatymuose. Giliuką galite įsidėti ir į telefono ekraną: <a href="${esc(new URL('/telefone', account.url).href)}" style="color:#5f6e45">kaip tai padaryti</a>.`, true)}</div>`
    : account ? para(`Knygelę, klausimyną ir Giliuką visada rasite <a href="${esc(account.url)}" style="color:#5f6e45">savo paskyroje</a>. Prisijunkite su savo įprastu slaptažodžiu. Jei jo neprisimenate, prisijungimo puslapyje paspauskite „Pamiršau slaptažodį“.`) : ''
  const boxText = account?.password
    ? `JŪSŲ PASKYRA\nJoje rasite knygelę, klausimyną apie vaiką ir Giliuką, DI pagalbininką.\nPrisijunkite: ${account.url}\nEl. paštas: ${to}\nSlaptažodis: ${account.password}\nSlaptažodį bet kada galite pasikeisti paskyros nustatymuose.\nKaip įsidėti Giliuką į telefono ekraną: ${new URL('/telefone', account.url).href}\n\n`
    : account ? `Knygelę, klausimyną ir Giliuką rasite savo paskyroje: ${account.url}\n\n` : ''
  return send(to, account?.password ? 'Jūsų „Giliuko meniu“ knygelė ir prisijungimas' : 'Jūsų „Giliuko meniu“ atsisiuntimo nuoroda',
    `Ačiū, kad įsigijote „Giliuko meniu“!\n\nAtsisiųskite PDF čia:\n${links.join('\n')}\n\nNuoroda asmeninė. Išsaugokite šį laišką, kad galėtumėte atsisiųsti dar kartą.\n\n${boxText}Skanaus ir ramių akimirkų prie bendro stalo!\n„Giliuko meniu“`,
    'Ačiū, kad įsigijote „Giliuko meniu“!',
    `${para('Jūsų PDF paruoštas. Atsisiųskite jį paspaudę mygtuką:')}${links.map(l => btn(l, 'Atsisiųsti „Giliuko meniu“ (PDF)')).join('')}
        ${para('Nuoroda asmeninė. Išsaugokite šį laišką, kad galėtumėte atsisiųsti dar kartą.', true)}${box}
        <p style="font-style:italic;font-size:17px;margin-top:24px">Skanaus ir ramių akimirkų prie bendro stalo!</p>`)
}

export const sendReset = (to, url) => send(to, 'Naujas „Giliuko meniu“ slaptažodis',
  `Sveiki!\n\nNaują slaptažodį susikurkite čia:\n${url}\n\nNuoroda galioja 2 valandas ir veikia vieną kartą. Jei slaptažodžio keisti neprašėte, šį laišką tiesiog ištrinkite.\n\n„Giliuko meniu“`,
  'Naujas slaptažodis', `${para('Paspauskite mygtuką ir susikurkite naują „Giliuko meniu“ paskyros slaptažodį:')}${btn(url, 'Sukurti slaptažodį')}${para('Nuoroda galioja 2 valandas ir veikia vieną kartą. Jei slaptažodžio keisti neprašėte, šį laišką tiesiog ištrinkite.', true)}`)

/** A new login sent by the owner from /admin. */
export const sendLogin = (to, account) => send(to, 'Jūsų „Giliuko meniu“ prisijungimas',
  `Sveiki!\n\nJūsų „Giliuko meniu“ paskyra: ${account.url}\nEl. paštas: ${to}\nSlaptažodis: ${account.password}\n\nSlaptažodį bet kada galite pasikeisti paskyros nustatymuose.\n\n„Giliuko meniu“`,
  'Jūsų prisijungimas', `${para('Paskyroje rasite savo knygelę, klausimyną apie vaiką ir Giliuką, DI pagalbininką.')}
  <p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.8;margin:0">El. paštas: <b>${esc(to)}</b><br>Slaptažodis: <b style="font-family:Consolas,Menlo,monospace;font-size:17px;letter-spacing:1px">${esc(account.password)}</b></p>
  ${btn(account.url, 'Prisijungti')}${para('Slaptažodį bet kada galite pasikeisti paskyros nustatymuose.', true)}`)
