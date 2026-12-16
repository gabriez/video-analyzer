# Frontend Engineering Rules & Guidelines (`web/`)

## 1. Component Architecture
- **One Reusable Component Per File**: Every reusable UI component must live in its own dedicated file under `web/src/components/`.
- **Clean Separation**: Keep page files (`web/src/app/**/page.tsx`) thin—compose reusable components and call domain API classes (`*ApiCalls`) rather than embedding raw HTTP calls or duplicated UI blocks.

## 2. Routing & Zero Magic Strings
- **Centralized Routes**: Never hardcode route strings in `<Link href="...">`, `router.push(...)`, `router.replace(...)`, or API paths.
- **Single Source of Truth**: Import `routes`, `API_ROUTES`, and `STORAGE_KEYS` from `@/shared/constants` everywhere.

## 3. Forms & State
- **TanStack Form**: All interactive forms (login, register, video ingestion, GitHub repo, Mega Sync linking) must use `useForm` from `@tanstack/react-form`.
- **No Raw Credential Persistence**: Never store or log external service passwords (e.g. Mega); clear form state immediately after submission.

## 4. API Integration Standard (`pactum-web` Pattern)
- **Typed `HttpClient` + `*ApiCalls`**: All backend requests must go through `HttpClient` (`@/lib/httpClient`) and domain classes (`AuthApiCalls`, `LinksApiCalls`, `ConnectionsApiCalls`) returning `ApiResponse<T>` or `ApiPaginatedResponse<T>` via `handleApiError`.
- **Token Injection**: Auth tokens are injected automatically by `httpClient`'s `TokenProvider`.

## 5. Layout, Modals & Motion
- **Collapsible + Responsive Navigation**: Desktop sidebar must be collapsible; mobile viewports must use a top bar with a hamburger menu drawer.
- **Full-Screen Centered Modals**: All modals must use a full-viewport backdrop (`position: fixed; inset: 0;`) with centered content.
- **Animations**: Use `motion/react` (`motion` package) for smooth modal, drawer, and view transitions.

## 6. Validation Pipeline
Before committing any frontend change:
1. `pnpm --filter @video-analyzer/web type-check` (`tsc --noEmit`)
2. `pnpm --filter @video-analyzer/web build` (`next build`)
3. `pnpm exec biome check web/src`
