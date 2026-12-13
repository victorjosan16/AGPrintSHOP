# AGPrintSHOP · Compania de agenți un.print

Panou PWA (se instalează pe telefon ca aplicație) pentru o echipă de agenți Claude organizată ca o firmă:
tu ești patronul, **Directorul** împarte obiectivul în sarcini, agenții lucrează, iar nimic nu iese fără aprobarea ta.

## Ce are

| Ecran | Ce faci acolo |
|---|---|
| **Birou** | Dai un obiectiv Directorului, vezi ce așteaptă aprobarea și activitatea echipei |
| **Sediu** | Biroul virtual în pixel art: fiecare departament e o cameră, fiecare agent un personaj la birou, cu starea live („Se gândește…”, „Gata ✓”, „Liber”); la predare zboară un plic de la un birou la altul |
| **Documente** | Biblioteca companiei (prețuri, ghid de brand, șabloane, reguli de producție) — alegi ce departamente citesc fiecare document; rezultatele aprobate se pot salva aici |
| **Fluxuri** | Lanțuri între departamente: Directorul construiește lanțul, fiecare agent primește munca colegului, o continuă și i-o predă următorului; vezi pașii, progresul și conversațiile dintre agenți |
| **Echipă** | Organigrama pe departamente; chat și **dosar** pentru fiecare angajat; **+ Angajează prin HR**; evaluarea echipei |
| **Sarcini** | Kanban: De făcut → În lucru → La aprobare → Gata |
| **Aprobări** | Aprobi, ceri „Refă" cu ce trebuie schimbat, copiezi rezultatul |
| **Setări** | Cheia API, modelul, **Memoria companiei** (brand, prețuri, termene), export/import |

Toți agenții sunt angajați ai tipografiei un.print:

| Departament | Angajați |
|---|---|
| Conducere | Director, HR |
| Marketing | Caption Instagram, Reels cu mascota, Plan postări, Campanii și promoții |
| Vânzări și clienți | Ofertant comenzi, Răspunsuri DM, Clienți corporativi, Recenzii și fidelizare |
| Design și prepress | Idei design, Verificare fișiere |
| Producție și stoc | Producție și stoc |
| Comenzi și livrare | Comenzi și livrare |
| Financiar | Costuri și profit |
| IT | Arhitect CRM |

Faza 1 (MVP): Director, HR, Caption Instagram, Ofertant comenzi, Răspunsuri DM.
Instrucțiunile lor sunt în `agents.js` și se pot edita și din aplicație.

## Angajați ca în viața reală

1. **Post vacant**: Echipă → *+ Angajează prin HR* → scrii de cine ai nevoie („am nevoie de un SMM”).
2. **Interviu**: HR îți pune 3–4 întrebări, apoi scrie **fișa postului**, skill-urile de start și 2–3 **sarcini de test**.
3. **Perioada de probă**: aprobi sarcinile de test, apoi *Confirmă angajarea* din dosar (sau *Nu trece proba*).
4. **Dezvoltare**: în **dosarul** angajatului:
   - **Skill-uri**: *+ Skill nou* → spui ce vrei să învețe, HR scrie skill-ul, tu îl aprobi.
   - **Lecții**: când apeși *Refă* cu o corectură, HR propune o regulă generală; după ce o aprobi, angajatul o respectă mereu.
   - **Exemple model**: ce aprobi din prima (și mesajele marcate ⭐ în chat) devine model de stil.
   - **Performanță**: sarcini aprobate, % din prima, refaceri → nivel Junior / Middle / Senior.
5. **Evaluare**: *Cere evaluare* (pe angajat) sau *Evaluarea echipei* — HR îți spune ce să îmbunătățești și unde lipsește un om.

Instrucțiunile trimise la Claude pentru fiecare angajat = fișa postului + skill-uri + lecții aprobate + ultimele 3 exemple model + memoria companiei.

## Cum funcționează

- Aplicație statică (HTML + JS, fără server, fără build). Rulează pe GitHub Pages.
- Agenții vorbesc direct cu API-ul Claude (`api.anthropic.com`) folosind cheia ta.
- **Cheia API, sarcinile și conversațiile stau doar pe telefonul tău** (localStorage). Nu sunt în cod și nu ajung în repo.
- Pe alt dispozitiv: Setări → Exportă copie, apoi Importă copie (fără cheie).

## Publicare pe GitHub Pages

1. Fă merge la acest cod în `main`.
2. În repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Workflow-ul „Publică pe GitHub Pages" pornește singur la fiecare push în `main`.
   Linkul apare în tab-ul **Actions** și în Settings → Pages (de forma `https://victorjosan16.github.io/AGPrintSHOP/`).

> Repo-ul e privat. GitHub Pages pentru repo-uri private cere un plan plătit (GitHub Pro).
> Pe planul gratuit, fă repo-ul public: e sigur, pentru că nu conține nicio cheie sau date.

## Pe telefon

1. Deschide linkul în Chrome (Android) → meniul ⋮ → **Instalează aplicația** / **Adaugă pe ecranul de pornire**.
2. Setări → lipește cheia API de la [console.anthropic.com](https://console.anthropic.com) → **Testează conexiunea**.
3. Setări → Memoria companiei → completează prețurile, ca Ofertantul să calculeze corect.
4. Birou → scrie obiectivul → **Dă obiectivul Directorului**.

## Pornire locală

```bash
python3 -m http.server 8080
# apoi deschide http://localhost:8080
```

## Pași următori posibili

- Sincronizare între dispozitive (Supabase) în loc de export/import
- Publicare automată prin Postiz după aprobare
- Legătură cu stocul din CRM
