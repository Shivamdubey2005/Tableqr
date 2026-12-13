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

## Speed aur zyada logon ke liye
- Apne computer par test mein: ek saath 100 log menu kholein aur 200 log order status dekhein, tab bhi koi error nahi aaya (menu 25 millisecond, status 13 millisecond). Asli internet aur Render par ye kuch dheema hoga.
- Badi photos menu ke data se alag aur cache hone wale links par jati hain, data compress hota hai, aur customer ka phone tab chhupa hone par server ko nahi poochta.
- Render par **free plan mat lein** (wo so jata hai aur pehli request 30-60 second leti hai). **Starter** plan theek hai. Health Check Path mein `/healthz` daal dein.
- Ye server ek hi machine par chalta hai (data SQLite file mein hai). Isliye zyada load aaye to Render par bada plan (zyada CPU/RAM) lein. Kai machines par bantna isme mumkin nahi.
- Kitne restaurants tak ye chalega, iska pakka andaza main nahi de sakta. Pehle kuch restaurants par chalakar Render ke metrics (CPU aur memory) dekhte rahein. Bahut zyada hone par database Postgres par le jana hoga.

## Admin approval (platform admin)
- Naya restaurant signup karta hai to wo **pending** rehta hai. Jab tak admin approve na kare: dashboard, menu, QR, orders, kitchen aur uski website kuch nahi chalta.
- Admin panel: `https://aapka-domain/superadmin`. Login ke liye hosting mein ye 2 settings zaroori hain:
  `ADMIN_EMAIL` aur `ADMIN_PASSWORD` (lamba, mushkil password rakhein). Ye settings na hon to admin login band rehta hai.
- Admin ke paas 4 buttons: Approve, Reject, Suspend (approved restaurant ko rokna), Re-activate.
- Purana database upgrade hone par jo restaurants pehle se chal rahe the, wo apne aap **approved** ho jate hain.
- Admin ka password badalna ho to hosting ki setting badal kar restart karein.

## Mobile app (PWA)
Website khud app ki tarah install hoti hai. HTTPS par kholne par owner ke dashboard mein "📲 App install karein" button aata hai
(Android Chrome). iPhone par Safari → Share → Add to Home Screen. Install `localhost` ya bina HTTPS ke nahi chalta.
Play Store / App Store par daalne ke liye ye live HTTPS website Android ke liye Bubblewrap (TWA), iPhone ke liye Capacitor se wrap hoti hai.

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
