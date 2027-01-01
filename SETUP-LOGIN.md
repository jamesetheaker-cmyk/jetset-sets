# Turning on "Continue with Google"

About 15 minutes, all in a phone browser. Nothing here goes in a chat.

## 1. Supabase project
1. Go to supabase.com → **Start your project** → sign in with GitHub.
2. **New project**. Name: `q-aggregator`. Region: **Central EU (Frankfurt)**. Let it generate the database password and keep it in your password manager. **Create**.

## 2. Database
1. In the project: **SQL Editor** → **New query**.
2. Paste all of `supabase/setup.sql` from this repo.
3. Replace `YOUR_GOOGLE_EMAIL@gmail.com` with the Google address you'll sign in with (this is what lets you see the user count).
4. **Run**. It should say "Success".

## 3. Google sign-in client
1. In Supabase: **Authentication** → **Sign In / Providers** → **Google**. Copy the **Callback URL** shown there (ends in `/auth/v1/callback`).
2. console.cloud.google.com, in the project you used for the YouTube key → **Google Auth Platform** (or APIs & Services → OAuth consent screen) → **Get started**:
   app name `Q.aggregator`, your email as support and contact email, audience **External** → **Create**.
3. **Clients** → **Create client** → type **Web application**:
   - Authorised JavaScript origins: `https://jamesetheaker-cmyk.github.io`
   - Authorised redirect URIs: the Callback URL from step 3.1
   → **Create**. Keep the Client ID and Client secret on screen.
4. **Audience** → **Publish app**, so anyone can sign in (email and profile only, so no Google review).

## 4. Connect them
1. Back in Supabase → Google provider: switch it on, paste the **Client ID** and **Client secret** → **Save**.
2. **Authentication** → **URL Configuration**: Site URL `https://jamesetheaker-cmyk.github.io/jetset-sets/`, and add the same address under Redirect URLs → **Save**.

## 5. Tell the app
1. Supabase → **Project Settings** → **API Keys** (or Data API): copy the **Project URL** and the **publishable** (or `anon`) key.
2. GitHub → `jetset-sets` → **Settings** → **Secrets and variables** → **Actions** → **Variables** tab → **New repository variable**, twice:
   - `SUPABASE_URL` = the Project URL
   - `SUPABASE_ANON_KEY` = the publishable / anon key

   These two are meant to sit in the web page (access is enforced by the database rules), so they are variables, not secrets.
3. The next deploy (within 30 minutes, or Actions → Update catalogue and publish → Run workflow) switches sign-in on.

Never paste the Google **Client secret** or the Supabase **service_role / secret** key anywhere except the Supabase Google provider box.

## Users page
Signed in with the address from step 2.3, open `…/jetset-sets/#admin`.
