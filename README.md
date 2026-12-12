# TableQR — Restaurant QR ordering platform

Har restaurant owner apna account banata hai aur use milta hai: apni website, digital menu,
table-wise QR, live order tracking, waiter call, kitchen display, bill, owner dashboard aur reviews.

## Apne computer par chalana
1. Node.js 22.13 ya usse naya install karein (nodejs.org).
2. Is folder mein terminal kholein aur likhein: `node server.js`
3. Browser mein kholein: http://localhost:3000

Koi `npm install` nahi chahiye.

## Internet par live karna (QR phone par tabhi chalega)
1. Aisi hosting lein jo Node.js ya Docker chalaye **aur permanent disk/volume de**.
   Bina permanent disk ke restart par saara data mit sakta hai.
2. Ye folder upload karein (Dockerfile saath mein hai).
3. Environment settings: `NODE_ENV=production`, `DATA_DIR=<permanent disk ka folder>`, `TRUST_PROXY=1`
   (TRUST_PROXY sirf tab jab hosting ka proxy aage ho).
4. HTTPS zaroor rakhein. `NODE_ENV=production` mein login HTTPS ke bina nahi chalega.
5. Apna domain jodein, phir dashboard se QR print karein (domain badla to QR dobara print karne honge).

## Restaurant owner kya karega
Signup → Restaurant detail → Menu items → Table QR print → Kitchen screen tablet par kholein.

## UPI payment
- Owner "Restaurant detail" mein apni UPI ID daalta hai. Har bill ka alag QR banta hai: exact amount, usi restaurant ki UPI ID.
- Business/merchant UPI ID use karein. Personal ID par "UPI app kholein" button aksar fail hota hai.
- Live karne se pehle ₹1 ka asli test payment karke dekhein.

## Automatic WhatsApp alert (optional, platform admin ek baar karega)
1. Meta for Developers par WhatsApp Cloud API set karein, business number jodein aur permanent token banayein.
2. Ek "Utility" template banayein, 3 variables ke saath. Body:
   `Naya order aaya hai. Order number {{1}}, table {{2}}, total {{3}}. Dashboard check karein.`
3. Template approve hone par hosting mein ye environment settings daalein:
   `WA_TOKEN`, `WA_PHONE_ID`, `WA_TEMPLATE` (template ka naam), `WA_LANG` (template ki language, jaise `en`),
   `WA_API_VERSION` (Meta dashboard ke sample request mein jo version ho).
Phir har naye order ka message us restaurant owner ke number par jayega. Meta in messages ka charge le sakta hai.
Token kisi ko na dein aur code mein na likhein.

## Dhyan dein
- UPI payment seedha restaurant ko jata hai. Paisa aaya ya nahi, ye staff apne UPI app mein check karke
  "Paise mil gaye" dabaye. Automatic verification ke liye payment gateway jodna hoga.
- Kitchen screen owner ke login se chalti hai (alag staff login nahi hai).
- Password bhool gaye: `node reset-password.js email nayapassword`
- Backup: `DATA_DIR` folder ki copy rakhte rahein.
- Public launch se pehle privacy policy aur terms page jodein.
