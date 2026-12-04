# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

This repository is the developer's **personal portfolio**, an Angular 21 SPA with no backend. All application code lives in `frontend/`. The repository root only holds that folder and the git configuration.

> ⚠️ **Do not modify personal content.** Keep the author's personal data exactly as it is unless the user **explicitly** asks for a change. This covers the name, LinkedIn, phone, email, contact links, bio text and similar information. When editing code, never rewrite, translate, normalize or "improve" these values. If a change seems to require touching personal data, stop and ask first. This data lives mostly in `features/hero/hero.html`, `features/sobre-mim/`, `features/contato/contato.html`, `shared/footer/footer.html` and the `repo` links in `projetos.service.ts`.

**Language rule:** all UI text, identifiers, file names and routes are in **Portuguese (pt-BR)**. Keep new content consistent with that. Do not add English text to the UI, to route names, or to variable and class names that follow the Portuguese naming.

## Commands

All npm and Angular commands must run inside `frontend/`, where `package.json` and `angular.json` live. From the repository root:

- `cd frontend && npm install`: install dependencies
- `cd frontend && npm start`: dev server (`ng serve`)
- `cd frontend && npm run build`: production build to `frontend/dist/demo/browser`

There is **no test runner and no linter**. The production build (`strict` TS + `strictTemplates`) is the only automated check, so use it to validate changes. Do not invent test or lint scripts. If you add tooling, call it out explicitly.

## Deployment

Deployment is on **Netlify**, configured in `frontend/netlify.toml`:

- build command: `npx ng build`
- publish directory: `dist/demo/browser`
- SPA fallback: every path is rewritten to `index.html` for client-side routing
- the Netlify **base directory must be `frontend/`**

## Architecture

Paths below are relative to `frontend/src/app/` unless they start with `frontend/` or `public/`.

### Angular setup

- **NgModule-based, not standalone.** Every component sets `standalone: false` and must be declared in `app-module.ts`. Do not introduce standalone components.
- Routes are in `app-routing-module.ts`. Bootstrap uses `platformBrowserDynamic().bootstrapModule(AppModule)`.
- **Zoneless:** there is no `zone.js`: it is not in the dependencies and `polyfills` is empty. If a value is set inside an async callback (for example an `HttpClient` subscribe or a `setTimeout`), the view may not update on its own. Existing code calls `ChangeDetectorRef.detectChanges()` after the async work (see `projeto-detalhe.ts` and `sobre-mim.ts`). Follow that pattern or use signals.
- The code still uses some older APIs: `HttpClientModule`, `platformBrowserDynamic`, `*ngIf`/`*ngFor`. `MarkdownModule` (ngx-markdown) is imported but no component uses it. Do not migrate or remove any of these unless asked.

### Folder layout

- `features/`: home sections and routed pages
- `shared/`: navbar and footer
- `core/services/`: the data services that hold the portfolio content
- `frontend/public/`: static assets (see **Assets**)

### Home page and sections

The home route (`''`) is a **single long page**. `features/home/home.html` stacks the section components, and navbar links scroll to them with `routerLink="/" fragment="<id>"` (the router config sets `anchorScrolling: 'enabled'`).

Anchor ids **do not always match folder names**:

| Folder (`features/`) | Section `id` | In navbar |
|---|---|---|
| `hero` | `inicio` | yes |
| `sobre-mim` | `sobre` | yes |
| `minhas-stacks` | `stacks` | yes |
| `projetos` | `projetos` | yes |
| `feedbacks` | `feedbacks` | **no** |
| `experiencia` | `experiencia` | yes |
| `servicos` | `servicos` | yes |
| `linha-do-tempo` | `timeline` | yes |
| `contato` | `contato` | yes |

To **add, remove or reorder a section**, update all of these together:

1. the component in `features/`
2. its declaration in `app-module.ts`
3. its placement in `home.html`
4. the link in `shared/navbar/navbar.html`, if it should appear in the menu

The section `id` and the navbar `fragment` must match exactly. If they don't, scrolling breaks with no error.

### Routed pages

- `projetos/:slug` → `ProjetoDetalhe`, with the tabs `descricao`, `documentacao`, `galeriaProjeto` and `telasSistema`
- `stacks/:categoria` → `StackDetalhe` (by **category** slug), with the tabs `visao-geral`, `projetos` and `certificados`
- `creditos` → `Creditos`
- Unknown routes redirect to `''`.

For the "back" button on detail pages, use `NavigationService.getPreviousUrl()` instead of hardcoding a route.

## Content (no API)

All content is hardcoded in services or static files under `frontend/public/`.

### Projects: `core/services/projetos.service.ts`

- A `ProjetoDetalhado[]` list. Each `slug` is the route param, so it must be unique.
- `status`: only `'PUBLICADO'` cards are clickable and open the detail page. `'HOMOLOGACAO'` cards render as disabled with the label "Em Homologação". The placeholder projects use `status: 'HOMOLOGACAO'` and `slug: 'null'`. To publish a project, it needs a real slug **and** the status `'PUBLICADO'`.
- `progressBar` is a percentage. The detail page clamps it to 1–100.
- `descriptionDetalhes` points to an HTML file (for example `projects/sinca/descricao.html`). `ProjetoDetalhe` fetches that file with `HttpClient` and renders it with `bypassSecurityTrustHtml` + `[innerHTML]`, so put only trusted, hand-written HTML there.
- Project assets go in `public/projects/<slug>/`, using `img/` for the cover and icon and `galeria/` for screenshots and photos.

### Stacks: `core/services/stacks.service.ts`

- Categories contain subcategories. Category slugs: `backend`, `frontend`, `arquitetura`, `devops`, `mensageria`, `testes`, `database`, `cloud`, `ia-machine-learning`, `ferramentas`.
- **Subcategory slugs are only unique inside their category.** For example, `java` exists under both `backend` and `testes`.
- `projectSlugs` on a subcategory must match real project `slug`s.
- Each category has an explicit `icon` path, and the icon file names do not follow the slugs (`icon/teste.png`, `icon/ia.png`, `icon/ferramenta.png`). Always use the `icon` field; never build the path from the slug.

### Certificates: `public/certificados/certificados.json`

- Loaded at runtime over HTTP by `MinhasStacks`, which counts certificates per category, and by `StackDetalhe`. The list is currently empty (`[]`).
- Each entry needs **both** `category` and `subcategory`, matching slugs in `stacks.service.ts`. Because subcategory slugs repeat across categories, the pair is what identifies a certificate's place.
- `file` is relative to `public/` (for example `certificados/java-spring-boot.pdf`), and the PDF goes in `public/certificados/`. See the README in that folder.
- A wrong slug does not cause an error. The certificate just doesn't show up.

## The `'null'` string convention

Fields that are not filled in yet use the **literal string `'null'`**, not a real `null` (for example `link: 'null'` or `docs: 'null'`).

- Components treat `''`, `'null'` and `'undefined'` as empty. They show a fallback image or hide the link.
- The helpers that do this are in `features/projetos/projetos.ts` and `features/projeto-detalhe/projeto-detalhe.ts`.
- Keep using this convention for placeholder data. If you change it, update those helpers in the same change and never mix the two conventions.

## Assets and styles

- `frontend/public/` is copied to the build root, so asset paths in code are relative to it, with **no leading `public/`** (for example `icon/backend.png` or `img/logo.png`).
- Global styles are in `frontend/src/global_styles.css`. Every component also has its own `.css` file.
- The stack icon licenses are in `public/license/` and are credited on the `creditos` page. Keep that page in sync if you add or remove icon sources.

## Checklist before finishing a change

- [ ] No personal data was modified.
- [ ] New components are `standalone: false` and declared in `app-module.ts`.
- [ ] Async state updates trigger change detection (`detectChanges()` or signals).
- [ ] If a section was added or moved: `home.html`, `app-module.ts` and the navbar are updated, and the `id` matches the `fragment`.
- [ ] Placeholders use the `'null'` string convention.
- [ ] Cross-references exist: project `slug`s ↔ `projectSlugs`, and certificate `category`/`subcategory` ↔ `stacks.service.ts`.
- [ ] New user-facing text is in pt-BR.
- [ ] Asset paths have no leading `public/`.
- [ ] `cd frontend && npm run build` succeeds.
