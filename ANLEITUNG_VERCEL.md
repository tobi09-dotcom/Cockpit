# Anleitung für Tobi: Vom HTML-Prototyp zur dynamischen Web-App auf Vercel

Diese Anleitung zeigt dir Schritt für Schritt, wie du deinen aktuellen Prototyp (`van_rysel_d100_cockpit(1).html`) **als echte, dynamische Web-App** auf **Vercel** online bringst – inklusive Account-Erstellung, sauberer Projektstruktur und HTTPS für Web Bluetooth.

> **Wichtig vorab:** Dein Prototyp nutzt **Web Bluetooth** (Van Rysel D100, Pulsgurt, Trittfrequenz) und die **Wake Lock API**. Diese Browser-APIs funktionieren **nur über HTTPS** (oder `localhost`). Vercel liefert dir automatisch eine kostenlose HTTPS-URL – das ist für das Cockpit ideal.

---

## Überblick: Statische HTML-Seite vs. dynamische App

| | Rohe HTML-Datei | Dynamische App (Next.js auf Vercel) |
|---|---|---|
| Aufbau | Eine einzelne Datei (`2.513` Zeilen) | Sauber aufgeteilte Komponenten & echte Routen (`/`, `/analysis`, …) |
| Daten | Nur lokal im jeweiligen Browser (`localStorage`) | Bereit für eine echte Datenbank & API-Routes (Fahrten auf allen Geräten synchron) |
| Updates | Datei manuell neu hochladen | Jeder `git push` aktualisiert die Live-Seite automatisch |
| Bluetooth | Funktioniert per Datei oft gar nicht | Funktioniert zuverlässig dank automatischem **HTTPS** |

**Empfehlung:** Wir nutzen **Next.js (App Router)**. Das ist das Standard-Framework von Vercel – es läuft dort ohne Zusatzkonfiguration und kann sowohl dynamische UI im Browser als auch Server-Funktionen / API-Routes abbilden.

---

## Schritt 1: GitHub-Account & Repository prüfen

Vercel verbindet sich am einfachsten direkt mit **GitHub**.

1. Falls du noch keinen GitHub-Account hast: auf [https://github.com](https://github.com) kostenlos registrieren.
2. Stelle sicher, dass euer Projektordner `Cockpit` als GitHub-Repository existiert (z. B. `dein-name/Cockpit`).
   - Falls du noch nicht mit Git auf der Kommandozeile arbeitest, kannst du für den Anfang **GitHub Desktop** ([https://desktop.github.com](https://desktop.github.com)) installieren – damit kannst du Commits und Pushes per Klick machen.
3. Optional: Benenne die HTML-Datei später sauber um (oder nutze sie als Vorlage beim Umbau in Schritt 3). Umlaute, Leerzeichen und Klammern wie `(1)` in Dateinamen sollten in Webprojekten vermieden werden.

---

## Schritt 2: Kostenlosen Vercel-Account erstellen

1. Gehe auf [https://vercel.com](https://vercel.com) und klicke oben rechts auf **Sign Up**.
2. Wähle als Plan **Hobby** (dauerhaft kostenlos für private, nicht-kommerzielle Projekte).
3. Gib einen Namen/Workspace-Namen ein (z. B. `tobi-cockpit`).
4. Klicke auf **Continue with GitHub**.
   - **Tipp:** Melde dich direkt über GitHub an (nicht separat per E-Mail). So kann Vercel später direkt auf dein Repository zugreifen.
5. Bestätige die Autorisierung bei GitHub und wähle aus, ob Vercel auf **All repositories** oder nur auf **Only select repositories → `Cockpit`** zugreifen darf.
   - Für den Anfang reicht **Only select repositories → `Cockpit`**.

Damit ist dein Account fertig!

---

## Schritt 3: Den HTML-Prototyp in eine dynamische Next.js-App umwandeln

Wenn du einfach nur die Datei `van_rysel_d100_cockpit(1).html` auf Vercel legst, ist es weiterhin nur eine rohe statische HTML-Datei. Damit es **dynamisch und sauber wartbar** wird, baust du im Repository ein Next.js-Projekt auf.

### 3.1 Voraussetzungen auf deinem PC

Du brauchst **Node.js** (LTS-Version, z. B. von [https://nodejs.org](https://nodejs.org)). Prüfe im Terminal (PowerShell oder VS Code Terminal):

```bash
node -v
npm -v
```

### 3.2 Neues Next.js-Projekt anlegen

Im Ordner `Cockpit` (oder zuerst in einem neuen Unterordner/Branch, um deinen Prototyp als Backup zu behalten):

```bash
npx create-next-app@latest cockpit-app
```

Bei den Fragen kannst du die Standard-Empfehlungen nehmen:
- **TypeScript:** Yes
- **ESLint:** Yes
- **Tailwind CSS:** Yes (oder No, falls du dein eigenes CSS aus dem Prototyp 1:1 übernehmen willst)
- **src/ directory:** Yes
- **App Router:** Yes
- **Customize import alias:** No

Danach kannst du die App lokal starten:

```bash
cd cockpit-app
npm run dev
```

Öffne [http://localhost:3000](http://localhost:3000) im Browser.

### 3.3 Deinen Prototyp sinnvoll aufteilen

Statt alles in einer 2.513-Zeilen-Datei zu lassen, teilst du den Code aus `van_rysel_d100_cockpit(1).html` in saubere Bausteine auf:

```text
src/
├── app/
│   ├── layout.tsx              # Grundlayout, Meta-Tags, Dark-Theme, Safe-Area
│   ├── globals.css             # Deine CSS-Variablen & Styles (:root { --bg: ... })
│   ├── page.tsx                # Live-Cockpit (D100, Watt, HR, Trittfrequenz, Timer)
│   ├── analysis/
│   │   └── page.tsx            # Analyse-Ansicht (Fahrtenliste, Statistik, Chart)
│   └── api/
│       └── rides/
│           └── route.ts        # Backend-Endpoint (GET/POST/DELETE für Fahrten)
├── components/
│   ├── TopBar.tsx              # Sensor-Buttons, Uhrzeit, Navigation
│   ├── RideChart.tsx           # Dein interaktives Canvas-Diagramm
│   └── MinuteTable.tsx         # Tabelle mit Minuten-Werten
└── lib/
    ├── bluetooth.ts            # Web Bluetooth (FTMS 0x1826, HR 0x180D, CSC 0x1816)
    ├── storage.ts              # Laden/Speichern (später API statt nur localStorage)
    └── export.ts               # TCX-, JSON- und Minuten-Export
```

### 3.4 Sehr wichtig für Web Bluetooth & `localStorage` in Next.js!

Next.js rendert Seiten standardmäßig zuerst auf dem **Server** (SSR). Auf dem Server gibt es aber kein `window`, kein `localStorage` und kein `navigator.bluetooth`.

Deshalb gilt:
1. Schreibe ganz oben in jede Datei/Komponente, die Browser-APIs nutzt:
   ```tsx
   'use client';
   ```
2. Greife auf `localStorage` und `navigator.bluetooth` nur innerhalb von `useEffect(...)` oder Button-Click-Handlern (`onClick`) zu – nicht direkt beim ersten Rendern.
3. **Web Bluetooth braucht immer einen echten Klick vom Benutzer** (`requestDevice`). Das funktioniert bei dir im Prototyp schon richtig über die Buttons.

### 3.5 Echte Dynamik & zentrale Speicherung (optional direkt oder als Schritt 2)

Aktuell speichert dein Prototyp Fahrten nur in `localStorage`. Das bedeutet: Fahrten auf dem iPad tauchen auf dem PC nicht auf.

Wenn du möchtest, dass Fahrten **echt dynamisch und geräteübergreifend** gespeichert werden:
1. Lege über **Vercel → Storage / Marketplace** z. B. eine kostenlose **Supabase**- oder **Postgres**-Datenbank an.
2. Vercel fügt die Zugangsdaten automatisch als **Environment Variables** ein.
3. Baue in `src/app/api/rides/route.ts` deine API-Endpunkte (`GET` zum Laden aller Fahrten, `POST` zum Speichern einer Fahrt, `DELETE` zum Löschen).
4. Im Frontend rufst du dann `fetch('/api/rides')` statt `localStorage.getItem(...)` auf.

### 3.6 Änderungen auf GitHub hochladen

Wenn lokal alles fehlerfrei läuft (`npm run build` testen!):

```bash
npm run build
git add .
git commit -m "Next.js Cockpit App erstellt"
git push
```

*(Oder per Klick über GitHub Desktop: Summary eingeben → **Commit to main** → **Push origin**.)*

---

## Schritt 4: Projekt auf Vercel deployen

1. Öffne dein Vercel-Dashboard ([https://vercel.com/dashboard](https://vercel.com/dashboard)).
2. Klicke auf **Add New… → Project**.
3. Suche dein GitHub-Repository `Cockpit` und klicke auf **Import**.
4. Prüfe die Einstellungen:
   - **Framework Preset:** sollte automatisch auf **Next.js** stehen.
   - **Root Directory:** leer lassen (oder `cockpit-app` wählen, falls dein Next.js-Projekt in diesem Unterordner liegt!).
   - **Environment Variables:** nur nötig, wenn du schon eine Datenbank (z. B. Supabase) angebunden hast.
5. Klicke auf **Deploy**.

Nach ca. 1–2 Minuten bekommst du deine eigene Live-URL, z. B.:

```text
https://cockpit-deinname.vercel.app
```

**Das Beste daran:** Ab jetzt musst du auf Vercel fast nichts mehr manuell machen. Jedes Mal, wenn du neue Änderungen zu GitHub pushst, baut Vercel die Seite automatisch neu und veröffentlicht sie.

---

## Schritt 5: Auf Handy, Tablet & PC testen

1. Öffne die Vercel-HTTPS-URL auf deinem Gerät:
   - **PC / Android:** **Chrome** oder **Edge** (unterstützen Web Bluetooth direkt).
   - **iPhone / iPad:** **Bluefy** (Safari auf iOS unterstützt kein Web Bluetooth).
2. Teste der Reihe nach:
   - [ ] Startseite (Cockpit) lädt sauber ohne weiße Seite / Fehler
   - [ ] Demo-Modus startet und zeigt Live-Werte
   - [ ] Navigation zur Analyse-Ansicht funktioniert
   - [ ] D100 / Pulsgurt / Trittfrequenz lassen sich koppeln (über HTTPS)
   - [ ] Fahrt stoppen & speichern funktioniert
   - [ ] Export (TCX / JSON) funktioniert

---

## Häufige Stolperfallen (und wie du sie vermeidest)

- **„Only a blank page / 404 Not Found“:**
  Vercel sucht eine Startseite (`index.html` oder ein Next.js-`app/page.tsx`). Wenn deine einzige Datei `van_rysel_d100_cockpit(1).html` heißt, findet Vercel nichts unter `/`. Mit der Next.js-Struktur aus Schritt 3 ist das automatisch gelöst.
- **Fehler `window is not defined` oder `navigator is not defined` beim Build:**
  Du hast vergessen, `'use client'` oben in die Komponente zu schreiben, oder greifst außerhalb von `useEffect` / einem Click-Handler auf `window`/`localStorage`/`navigator` zu.
- **Web Bluetooth-Button macht nichts / zeigt Fehler:**
  Prüfe, ob du über **https://** auf die Seite zugreifst und einen unterstützten Browser nutzt (Chrome/Edge oder Bluefy auf iOS).
- **Build fehlgeschlagen wegen Root Directory:**
  Falls du `cockpit-app/` als Unterordner im Repo hast, stelle in Vercel unter **Settings → General → Root Directory** genau `cockpit-app` ein.
- **Fahrten nach Reload weg oder nur auf einem Gerät sichtbar:**
  Das passiert, solange noch `localStorage` verwendet wird. Mit einer Datenbank (Schritt 3.5) sind die Fahrten dauerhaft und auf allen Geräten verfügbar.

---

## Kurze Checkliste zum Abhaken

- [ ] GitHub-Account & Repository `Cockpit` bereit
- [ ] Kostenlosen Vercel-Account (Hobby) über GitHub erstellt
- [ ] Prototyp in Next.js-Struktur übertragen (`'use client'` für Bluetooth/`localStorage`)
- [ ] Lokal mit `npm run dev` und `npm run build` getestet
- [ ] Auf GitHub gepusht
- [ ] In Vercel importiert & deployed
- [ ] Live-HTTPS-URL mit Demo-Modus und echten Sensoren getestet
