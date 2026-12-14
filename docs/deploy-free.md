# Deploy VocaMart for free (Render + Neon)

Two platforms, both free, no credit card needed:

| Platform | Runs | Free plan notes |
|---|---|---|
| **Render** | the website (Next.js) and the API (FastAPI), in Singapore | sleeps after 15 minutes without visitors; the keep-awake job below prevents that |
| **Neon** | the database (Postgres with pgvector) | sleeps when idle and wakes in about a second; free with no expiry |

Payments stay in Razorpay **test mode**. Voice shopping works fully: the browser
does the speech recognition; only the server-side Whisper fallback (for browsers
without speech recognition) is left out to fit the free plan's 512 MB of memory.

Total time: about 30 minutes, most of it waiting for the first build.

---

## 1. Create the database on Neon

1. Sign up at <https://neon.tech> (you can use your GitHub account).
2. Create a project: name `vocamart`, Postgres version 16 or newer, region
   **AWS Asia Pacific (Singapore)** (closest to Render's Singapore servers).
3. On the project dashboard, press **Connect** and copy the connection string.
   It looks like
   `postgresql://user:password@ep-something.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`.
   Keep it private. You'll paste it into Render in step 2.

Nothing else is needed: VocaMart creates its tables and the `vector` extension
on its first start, and loads the 184-product catalog into the empty database.

## 2. Create both services on Render

1. Sign up at <https://render.com> with your GitHub account, and allow it to
   see the `VOCALMART-AI` repository.
2. In the dashboard choose **New → Blueprint**, pick the `VOCALMART-AI`
   repository and the `main` branch. Render reads `render.yaml` and shows two
   services: `vocamart-api` and `vocamart-web`.
3. Render asks for the values that aren't stored in the repository:

   | Service | Setting | Value |
   |---|---|---|
   | vocamart-api | `DATABASE_URL` | the Neon connection string from step 1 |
   | vocamart-api | `CORS_ORIGINS` | `https://vocamart-web.onrender.com` |
   | vocamart-api | `RAZORPAY_KEY_ID` | your `rzp_test_...` key |
   | vocamart-api | `RAZORPAY_KEY_SECRET` | your test key secret |
   | vocamart-web | `BACKEND_URL` | `https://vocamart-api.onrender.com` |

   If Render gives a service a different address (for example
   `vocamart-api-x1y2.onrender.com` because the name is taken), use that
   address instead, here and in step 4.
4. Press **Apply**. The first build takes 10–20 minutes (the API trains its
   small voice-command model while building).
5. When both show **Live**, open the website's address
   (`https://vocamart-web.onrender.com`). The first load after a build can take
   up to a minute.

If the addresses turned out different from what you typed in step 3, fix them:
open the service → **Environment**, correct the value, and press
**Save, rebuild and deploy** (the website reads `BACKEND_URL` while building).

## 3. Keep it awake (optional, recommended)

Free Render services sleep after 15 minutes without visitors, and the next
visitor then waits 30–60 seconds. A free GitHub Actions job in this repository
(`.github/workflows/keep-awake.yml`) visits both every 10 minutes.

On GitHub: the repository → **Settings → Secrets and variables → Actions →
Variables → New repository variable**, and add:

| Name | Value |
|---|---|
| `VOCAMART_WEB_URL` | `https://vocamart-web.onrender.com` |
| `VOCAMART_API_URL` | `https://vocamart-api.onrender.com` |

Check it under the **Actions** tab → **keep-awake** → **Run workflow**.

It runs from **9:30 am to 9:30 pm India time**. Render's free plan includes
750 hours a month per account, and two services kept awake 12 hours a day use
about 730 of them. Outside those hours the services sleep, and the first visit
takes 30–60 seconds. To change the hours, edit the `cron` line in
`.github/workflows/keep-awake.yml` (it is in UTC, 5½ hours behind India), but
keep the total around 12 hours a day.

The job only opens pages that don't use the database, so Neon still sleeps
when nobody is shopping and stays within its free allowance. GitHub pauses
scheduled jobs in repositories with no activity for 60 days; re-enable it under
**Actions** if that happens.

## 4. Try it

- Open the website in **Chrome** or **Edge**, press any key, and talk.
- Test payments with card `4111 1111 1111 1111`, any future date, any CVV, or
  UPI `success@razorpay`.
- Sign-ups are fresh: the hosted database is separate from the one on your laptop.

## Updating

Every push to `main` redeploys both services automatically.

## If something goes wrong

| Symptom | Fix |
|---|---|
| API build fails or runs out of memory | Render → vocamart-api → **Manual Deploy → Clear build cache & deploy** |
| Website shows "can't reach the store" | `BACKEND_URL` on vocamart-web must be the API's exact address; rebuild after changing it |
| Sign-in doesn't stick | `CORS_ORIGINS` on vocamart-api must be the website's exact `https://` address |
| API logs say "Unsafe production configuration" | the message names the setting to fix |
| First page after a while takes a minute | the services were asleep; set up step 3 |
