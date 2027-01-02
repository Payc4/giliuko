# Notes for Claude / developers

- **This repo is public.** Never commit the recipe text (`book/content/`), the PDF, or anything from the paid book beyond the two sample page images in `public/img/`. The landing page shows only 8 of the 24 recipe names (owner request): never publish the full list or the contents page. `.gitignore` covers them; check `git status` before committing.
- The sold PDF is uploaded on `/admin` and lives on the volume (`DATA_DIR/products/`). Selling is off until it exists.
- Stripe is called over REST in `lib/stripe.js` (no SDK). Keys only as Coolify runtime env vars; never in code, logs or chat.
- Purchases must stay idempotent: the thank-you page and the webhook can both report the same session (`store.addOnce`).
- No dashes (– or —) in any text buyers see: site, emails, Stripe description (owner request). `test/robust.mjs` checks this.
- Product wording comes from the author's draft; don't invent claims, reviews or testimonials. Numbers on the landing page (24 recipes, "dar 16", 15 family, 9 breakfast, 8 freezer, 6 lunch box, 30 pages) come from the book: update them if the book changes.
- **Children's data** (quiz answers, chats, facts) is sensitive health data: kept only in `DATA_DIR/users/<id>.json`, never logged, never shown on `/admin`, never sent anywhere but the Claude API (without the parent's email). A visitor without an account answers the quiz only in their own browser: never send those answers to the server. Consent is asked before anything is saved to an account. Build and test with fake families only.
- Giliukas' rules are in `prompts/giliukas.md` and `lib/safety.js`. Emergency texts are fixed in code and must stay so: the AI never answers those. Phone numbers (112, +370 5 236 2052, 116 123, 0 800 66366) were checked 2027-01; don't add others without checking the source.
- Everything must fit the child's age (client request): no food, recipe or menu suggestions for babies who only drink milk. Solid food starts between 4 and 6 months (Lithuanian guidance), never before 4. Age facts live in `public/js/ages.js`; change them there so the page and Giliukas stay the same.
- Generated passwords are emailed once and stored only as a scrypt hash. Never log them. The thank-you page may log a buyer in only to an account that same purchase created.
- The recipe text for the chat is uploaded on `/admin` (`DATA_DIR/products/receptai.txt`); never commit it.
- Node 22, one dependency (nodemailer). Run `npm test` (fake Stripe, SMTP and Claude; Playwright) before pushing.
