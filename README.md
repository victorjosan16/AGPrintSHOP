# AGPrintSHOP · Compania de agenți un.print

Panou PWA (se instalează pe telefon ca aplicație) pentru o echipă de agenți Claude organizată ca o firmă:
tu ești patronul, **Directorul** împarte obiectivul în sarcini, agenții lucrează, iar nimic nu iese fără aprobarea ta.

## Ce are

| Ecran | Ce faci acolo |
|---|---|
| **Birou** | Dai un obiectiv Directorului, vezi ce așteaptă aprobarea și activitatea echipei |
| **Echipă** | Organigrama pe departamente; apeși pe un agent și vorbești cu el; **+ Angajează agent** fără cod |
| **Sarcini** | Kanban: De făcut → În lucru → La aprobare → Gata |
| **Aprobări** | Aprobi, ceri „Refă" cu ce trebuie schimbat, copiezi rezultatul |
| **Setări** | Cheia API, modelul, **Memoria companiei** (brand, prețuri, termene), export/import |

Toți agenții sunt angajați ai tipografiei un.print:

| Departament | Angajați |
|---|---|
| Conducere | Director |
| Marketing | Caption Instagram, Reels cu mascota, Plan postări, Campanii și promoții |
| Vânzări și clienți | Ofertant comenzi, Răspunsuri DM, Clienți corporativi, Recenzii și fidelizare |
| Design și prepress | Idei design, Verificare fișiere |
| Producție și stoc | Producție și stoc |
| Comenzi și livrare | Comenzi și livrare |
| Financiar | Costuri și profit |
| IT | Arhitect CRM |

Faza 1 (MVP): Director, Caption Instagram, Ofertant comenzi, Răspunsuri DM.
Instrucțiunile lor sunt în `agents.js` și se pot edita și din aplicație.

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
