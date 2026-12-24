# NFX | VIP 2.0 — Owner Setup & Operations Guide (Hinglish)

## 1. Live Details
- **Apps Script Project**: `https://script.google.com/d/<SCRIPT_ID>/edit`
- **Deployment ID**: `<DEPLOYMENT_ID>`
- **Member Portal Link (`/exec`)**: `https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec`

---

## 2. Pehli Baar Setup (`setupProject`)
1. Upar diya **Apps Script Project** link kholein (apne Workspace owner account se).
2. Left side mein **Editor (`<>`)** par click karein aur `Setup.js` kholein.
3. Upar dropdown mein `setupProject` select karein aur **Run** dabayein.
4. Google permission maangega: **Review permissions** -> apna Workspace account select karke **Allow** karein.
5. Yeh automatically Google Sheet (`NFX | VIP 2.0 Database`), Drive folder (`NFX | VIP 2.0 Announcements`), Script Properties, aur 1 test member (`9990001`) bana dega.

---

## 3. Script Properties Check / Edit Karein
1. Apps Script mein **Project Settings (gear icon)** -> **Script Properties** par jaayein.
2. Check karein:
   - `ADMIN_EMAILS`: `<ADMIN_EMAIL>` (agar aur admin add karne hon toh comma se separate karein). Admin login: sirf email daalein, MT5 ID khaali chhodein, aur 8-digit code se login karein.
   - `SUPPORT_CONTACT`: `https://t.me/NitishFxEliteXBot`
   - `BREVO_API_KEY` aur `MAIL_FROM` (optional backup, jab Gmail email bhejne se mana kare, jaise daily limit khatam hone par): Brevo mein **SMTP & API -> API Keys** se key banayein. `MAIL_FROM` mein Brevo ka verified sender daalein, jaise `login@nitishfx.com`. Emails pehle Gmail se jaate hain. Dono set honge tabhi Brevo backup banega. Brevo ki **Security -> Authorized IPs** mein API keys ke liye unknown IP blocking on ho, toh Google ke badalte IP se bheje codes bhi ruk jaayenge. Audit log mein `EMAIL_SEND_FAILED` dikhe toh yahi pehle check karein.
   - `TELEGRAM_BOT_TOKEN` aur `TELEGRAM_CHAT_ID` (optional): Naye claim par Telegram alert chahiye toh yahan paste karein.

---

## 4. Launch Se Pehle Test Data Hatana
1. Apni Google Sheet (`NFX | VIP 2.0 Database`) kholein.
2. `Members` tab mein test member rows delete karein (ya apni real entry se replace karein).
3. `Content` / `Activity` mein agar koi test rows hain toh unhe delete kar dein.

---

## 5. Naya Update Deploy Karna (Same Link Rahega)
1. PowerShell mein project folder kholein:
   ```powershell
   clasp push --force
   clasp deploy -i <DEPLOYMENT_ID> -d "Update description"
   ```
2. Member `/exec` link kabhi change nahi hoga.

---

## 6. Backup & Restore
- **Backup**: Google Sheet (`NFX | VIP 2.0 Database`) kholein -> **File -> Make a copy** (ya **Download -> .xlsx**) har week save karein.
- **Restore**: Agar kabhi purani sheet restore karni ho, toh us Sheet ka ID copy karein aur **Project Settings -> Script Properties -> `SHEET_ID`** mein paste kar dein.
