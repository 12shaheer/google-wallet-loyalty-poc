# Google Wallet loyalty card proof of concept

This prototype issues one loyalty card per tester. The admin dashboard creates private card links, updates loyalty points and the program-wide offer, publishes promotional messages, and manages store coordinates. Testers save from a website using Google's official button. Google Wallet stores the live class and objects, so there is no database, custom mobile app, NFC, Bluetooth, or paid service dependency.

## Run locally without Google credentials

Use Node.js 22. The project has no dependencies to install.

```sh
cp .env.example .env
npm run dev
```

Open [the admin dashboard](http://127.0.0.1:3000/#admin) with the key in your local `.env` (`local-preview` by default in the example). Create a card, copy its private link, and open it in another tab. Preview data resets when the process stops. Preview verifies the website flow and form behavior. Actual Wallet saves, saved status and push delivery require Google mode.

## Connect a Google Wallet Demo Mode issuer

1. Create a Google Wallet issuer in the [Google Pay & Wallet Console](https://pay.google.com/business/console). Keep it in Demo Mode. Under **Manage test accounts**, add the Google accounts that will save cards. Issuer Admins and Developers are also eligible. Test passes display **[TEST ONLY]**. [Google's publishing and Demo Mode guide](https://developers.google.com/wallet/retail/loyalty-cards/test-and-go-live/request-publishing-access)
2. In Google Cloud, enable the **Google Wallet API** and create a service account and JSON key. Add the service account email as a **Developer** in the issuer console. Organization policies may restrict creating service account keys. [Google's REST credential setup](https://developers.google.com/wallet/retail/loyalty-cards/getting-started/auth/rest)
3. Set the variables below in the hosting dashboard. Keep the key JSON and admin key server-side. Locally, put the JSON on one line and wrap it in single quotes in `.env`. Deploy using the instructions below, then verify that `https://<your-host>/logo.png` returns the logo before initializing the program.
4. Visit `https://<your-host>/#admin` and select **Create loyalty program**. The API submits the class as `UNDER_REVIEW`. Google documents that it automatically becomes approved for object creation. Refresh the dashboard if approval is still pending. [Loyalty class reference](https://developers.google.com/wallet/reference/rest/v1/loyaltyclass)
5. Create a separate card for each tester, share the private URL, and have the tester click **Add to Google Wallet** while signed in with their designated account. Whoever saves first claims that card; share each link only with its intended tester. Refresh the dashboard to see Google's saved status. [Web issuance guide](https://developers.google.com/wallet/retail/loyalty-cards/web)

| Environment variable | Value |
| --- | --- |
| `WALLET_MODE` | `google` for the real API with your Demo Mode issuer |
| `ADMIN_KEY` | A random secret of at least 24 characters. Generate one with `openssl rand -hex 32`. |
| `GOOGLE_WALLET_ISSUER_ID` | Numeric issuer ID from the Wallet console |
| `GOOGLE_WALLET_CLASS_SUFFIX` | Dedicated test class suffix, default `loyalty_poc`. Use a new suffix if that class already serves other cards. |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Entire service-account key JSON as one secret |
| `PUBLIC_ORIGIN` | Stable public HTTPS origin with no trailing slash. Use this host when opening the dashboard and sharing card links. |
| `ISSUER_NAME`, `PROGRAM_NAME` | Branding used when the class is created |
| `PROGRAM_LOGO_URL` | Optional publicly accessible HTTPS logo. Defaults to `PUBLIC_ORIGIN/logo.png`. |

## Deploy and stay within the free tier

- **Railway Free** is the suggested hosted route for a business evaluation. Create a service directly from the repository, use the existing `npm start` configuration, generate a public domain, and set the variables above. Stay on Free and monitor usage. Railway's December 4, 2026 announcement says Free includes $5 monthly usage credits without a card. Limited Trial networking can restrict outbound access, so verify the Railway account if its service cannot reach Google. [Railway Free announcement](https://railway.com/changelog/2026-12-04-free-plan-5-dollars) · [Trial networking](https://docs.railway.com/pricing/free-trial)
- **Vercel Hobby** works for eligible personal, noncommercial testing. Import the repository, keep the framework preset as **Other**, let `vercel.json` select `public` for static output, and set the variables in Project Settings. The handler in `api/wallet.js` deploys as a Node.js function. Vercel restricts Hobby to personal, noncommercial use, so a company evaluation may require another host or a paid plan. [Hobby terms](https://vercel.com/docs/plans/hobby) · [Vercel Node.js functions](https://vercel.com/docs/functions/runtimes/node-js)
- The local preview is free. The documented Google Wallet Demo Mode workflow works with approved testers and lists no paid upgrade for these API features. This project needs no Supabase account or storage plan. Public customer issuance requires Google's publishing approval, and unrestricted lock-screen copy, configurable geofence radius or dwell time, and guaranteed delivery are unavailable through the documented Wallet features.

## On-device test checklist

| Test | What to check |
| --- | --- |
| Issue and save | Save a private card with an allowlisted Google account on a supported Android device. Verify the branding and test label in Wallet. Refresh admin to check whether Google reports the card saved. |
| Promotional push | Enable Wallet notifications on the device. Publish a class-wide message with the push checkbox enabled. Look for the Wallet notification and open it to verify the authored text inside the pass. A successful API response confirms acceptance, while the device confirms delivery. |
| Update points and offer | Change that card's points and save a new program offer. Open the same pass to verify both changes. Points can request an update push when the balance changes. Offer text updates in pass details. Use a promotional message when you also want a push. |
| Proximity | Configure a real test coordinate. On the tester's device, enable Wallet notifications and grant **precise** location access **all the time**. Save the card, approach the location from outside, and give Wallet time to show the nearby reminder. Record device, permissions, location, and observed behavior. |
| Clear test data | Clear the offer or locations and save the empty form. Old promotional messages can be removed from pass details. |

Google documents a maximum of three push-triggering promotional messages in 24 hours and the same stated limit for push-triggering field updates. Google may throttle delivery. Send a text-only message if pushes are throttled. The class holds up to ten messages, so remove old messages as needed. The issuer supplies the message inside the pass. Google controls lock-screen wording and alert presentation. Nearby alerts use `merchantLocations` (up to ten per class or object), Google chooses radius and dwell time, and the issuer cannot couple a custom promotional push to a geofence. Demo Mode is for allowlisted testers. Actual notification behavior must be confirmed on a supported device using your issuer. [Google's loyalty notification guide](https://developers.google.com/wallet/retail/loyalty-cards/use-cases/trigger-push-notifications) · [Google Wallet FAQ](https://developers.google.com/wallet/docs/faq)

For this proof of concept, use one admin operator. Google Wallet is the source of truth, and the app keeps no separate campaign delivery log or customer identity data. If a publish request times out, refresh and check card details before retrying.
