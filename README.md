# EXPERTVIN 360 – Intelligent Management Ecosystem

Sistem integrat ERP / MRP / CRM / WMS pentru Expertvin: comenzi, materiale, stocuri, producere, depozit,
plăți, sarcini, statistici, bot Telegram și asistent AI. O singură bază de date pentru toate departamentele.

## Pornire

Necesită **Node.js 22.5+** (folosește SQLite inclus în Node, fără alte instalări).

```bash
node server.js
```

Deschide http://localhost:8360

Pentru acces din rețeaua companiei: `HOST=0.0.0.0 PORT=8360 node server.js`.

Asistentul AI necesită pachetul Anthropic: `npm install` (o singură dată), apoi cheia API în **Setări**.

## Conturi demonstrative

Parola pentru toate conturile demo: `expertvin360` (se poate schimba cu variabila `EV_DEMO_PASSWORD`
înainte de prima pornire). **Schimbați parolele înainte de utilizarea reală** (Profilul meu → Schimbă parola).

| Utilizator | Rol |
|---|---|
| alexandru | Director (acces complet, setări, aprobări) |
| constantin, maria | Manageri vânzări |
| anna | Logistică |
| ecaterina | Tehnolog |
| valentina | Laborator |
| ion | Depozit |
| elena | Contabilitate |
| victor | Producere |

Datele demonstrative (clienți, produse, comenzi) sunt fictive. Pentru a începe de la zero, ștergeți folderul `data/`.

## Module

- **Dashboard** adaptat rolului: KPI, comenzi active, atenționări automate, sarcinile mele.
- **Comenzi** – pașaportul digital: 11 etape cu responsabil pe rol, rezervarea automată a materialelor,
  achiziții create automat pentru lipsuri, termen recalculat, plăți, documente, paleți, istoric complet.
  Modificarea cantităților recalculează necesarul; anularea eliberează rezervările.
- **Calculator termen** – data de livrare din stoc real, rezervări, termenele furnizorilor și calendarul celor 8 linii.
- **Produse** – pașaport (cod, EAN, specificații, linii compatibile), rețetă/BOM, cost real, preț minim.
- **Materiale** – stoc fizic / rezervat / blocat de laborator / disponibil / în transport, inventariere, prognoza achizițiilor 3–6 luni.
- **Achiziții & furnizori** – blocate până la confirmarea designului și preplată; recepție (opțional blocată de laborator); întârzieri furnizori.
- **Producere** – calendarul liniilor, rezervări automate, mentenanță.
- **Depozit** – hartă pe hale și poziții, căutare, pașaportul paletului, transfer, expediere, etichetă cu cod de bare.
- **Sarcini** – create automat la fiecare etapă, remindere zilnice, escaladare la director după 2 zile de întârziere, comentarii, „Există o problemă”.
- **Raport zilnic** – pe utilizator, imprimabil, trimis pe Telegram la ora setată (implicit 07:45).
- **Clienți, mostre, plăți & cash flow (12 săptămâni), statistici** (țări, categorii, lunar, profitabilitate pe client și produs).
- **Asistent AI** – întrebări în română / rusă / engleză, răspunsuri din datele reale (acces doar-citire).
- **Jurnal de audit** – fiecare modificare: cine, când, ce.

## Telegram

1. În Telegram: @BotFather → `/newbot` → copiați tokenul.
2. În platformă: Setări → Telegram → lipiți tokenul.
3. Fiecare angajat trimite botului `/start COD` (codul personal e în „Profilul meu”).

Botul trimite sarcinile cu butoane „✅ Executat” / „⚠️ Există o problemă”, remindere și raportul zilnic.
Comenzi: `/sarcini`, `/raport`, `/comanda EV-…`, `/stoc denumire`, plus întrebări libere (dacă AI-ul e configurat).

## Principii

- Cantitățile, stocurile, prețurile, termenele se calculează prin reguli exacte (`lib/logic.js`), nu de AI.
- AI-ul citește baza printr-o conexiune doar-citire și nu modifică nimic.
- Aprobările financiare, eliberarea loturilor și etapele comenzii se confirmă doar de rolul responsabil (sau director).

## Încă neincluse (etape viitoare)

- Model 3D al întreprinderii (Three.js) – acum există harta 2D a depozitului.
- Camere AI / computer vision pentru paleți.
- Integrare cu programul de contabilitate existent și imprimare automată pe imprimantele din rețea.
- Generator PDF pentru oferte, proforme, invoice și packing list (acum documentele se încarcă).
- Portal pentru clienți.

## Structură

```
server.js          server HTTP + automatizări periodice
lib/db.js          schema SQLite + date inițiale
lib/logic.js       reguli de business (necesar, rezervări, termene, etape, alerte)
lib/api.js         API REST + drepturi pe roluri
lib/telegram.js    bot Telegram
lib/ai.js          asistent AI (Claude, doar-citire)
public/            interfața web
data/              baza de date și documentele încărcate (backup: copiați acest folder)
```

## Publicare pe Render

Repository-ul conține `render.yaml`. Pe render.com: **New → Blueprint** → alegeți repository-ul `expertvin-360` → completați `EV_DEMO_PASSWORD` (parola inițială a conturilor) → **Apply**.

- Planul `free` e potrivit pentru demonstrație: serviciul adoarme după ~15 min de inactivitate, iar baza de date se resetează la fiecare repornire.
- Pentru lucru cu date reale: `plan: starter`, discul permanent din `render.yaml` și variabila `EV_DATA_DIR=/var/data`.
