# Split — navigation map

How people move through Split. Companion to [feature-map.md](feature-map.md), which covers what each feature does.

## Before: what was wrong

```mermaid
flowchart TB
  splash["/ signed out: splash"] -->|sign in, Clerk modal| home
  home["/ signed in: one long page<br/>create form (Bill / Trip / House)<br/>or join form, then To settle,<br/>Yours, Recent"]
  home -->|row| room
  avatar["Clerk avatar menu<br/>(only way in)"] --> contacts["/contacts"]
  avatar --> emails["/settings (Emails)"]
  room["/r/$code home<br/>header: back · logo · Invite · avatar<br/>+ FAB (trip, house)"]
  room --> add["/new"]
  room -->|Settle link in balance hero| settle["/settle"]
  room -->|rows at the bottom of house home| people["/people (house only)"]
  room -->|rows at the bottom of house home| recurring["/recurring (house only)"]
  room -->|Invite pill in the header| invite["Invite sheet"]
  room -->|bottom of the page| hide["Hide / Delete"]
```

- **Home did two jobs.** The create form sat above your rooms, so opening an existing bill meant scrolling past a form.
- **Contacts and Emails were hidden.** You could only reach them from the Clerk avatar menu.
- **Each room kind moved differently.** Settle was a link inside the balance card, People and Recurring were rows at the bottom of the house page, and adding was a floating button on trips and houses only.
- **The header was crowded.** It held back, the logo, Invite, sync status and the avatar. Invite was the loudest thing on the screen, even though you use it once per room.
- **Clerk's widgets** (`<SignIn>`, `<UserButton>`) looked different from the rest of the app and could not be themed to match.

## After: three tabs, actions float, back says where it goes

Rules (from Apple's HIG and Material 3, see the end):

1. **Tabs are places, never actions.** Every bar has exactly three tabs, so they're always evenly spaced.
2. **The main action floats** above the bar, bottom right: **New** on Home, **Add expense** / **Add charge** on a room's home. Bills don't get one, because the bill card already carries the next step (scan, assign, pay).
3. **Tabs vs. pushed screens.** A tab shows the bar. Any screen pushed on top of a tab hides the bar and shows a back button.
4. **Back is a labeled pill** that names where it goes: "‹ Home", "‹ Guate nov", "‹ You". The top bar never shows a title.
5. **Every room tab has the same header:** the room's name as the big title, with a line under it saying which tab you're on ("Settle up · …", "People · …").
6. **No halftone background.** It's a flat paper color everywhere.

```mermaid
flowchart TB
  subgraph App["App bar: Home · Contacts · You"]
    home["/ Home<br/>To settle · your house · yours · recent<br/>(+ New) floating"]
    contacts["/contacts Contacts"]
    you["/account You"]
  end
  home -->|+ New| new["/new<br/>‹ Home"]
  you --> emails["/settings Emails<br/>‹ You"]
  home -->|open a room| roomHome
  home -->|"Add charge, only one house"| add

  subgraph Room["Room bar: Trip/Bill/House · Settle · People"]
    roomHome["Room home<br/>(+ Add) floating on trip and house"]
    settle["Settle"]
    people["People<br/>invite · who's in · you · hide/delete"]
  end
  roomHome -->|+ Add| add["/new add<br/>‹ room name"]
  roomHome -->|The ticket| ticket["/check<br/>‹ room name"]
  roomHome -->|Recurring row| recurring["/recurring<br/>‹ room name"]
```

### App bar (signed in, outside a room)

| Tab | Route | What's there |
|---|---|---|
| Home | `/` | To settle card, your house (pinned; with a single one, **Add charge** if you can add), your bills and trips, recent, "Have a code?". Floating **New**. |
| Contacts | `/contacts` | Saved people and their emails |
| You | `/account` | Who you are, Emails, theme |

Pushed: `/new` (back to Home), `/settings` (back to You).

### Room bar (inside `/r/$code`)

| Tab | Route | Notes |
|---|---|---|
| Trip / Bill / House | `/r/$code` | Floating **Add expense** (trip) or **Add charge** (house, if you can add) |
| Settle | `/r/$code/settle` | |
| People | `/r/$code/people` | Invite (code, share link, email), who's in, your seat, hide or delete |

Pushed (back to the room): `/r/$code/new`, `/r/$code/check/*`, `/r/$code/recurring`.

### Top bar

- **Tabs outside a room:** the Ai Labs lockup.
- **Everywhere else:** the labeled back pill.
- **Right side, in rooms:** sync status (only when offline or syncing) and the avatar, or "Sign in".

### Screens without any bar

The signed-out splash, the invite splash, the "Who are you?" gate, the house gate, and the sign-in sheet.

### Sign-in (our own UI on Clerk's API)

Clerk still handles the sessions. The screens are ours, built on its hooks (`useSignIn`, `useSignUp`, `useClerk`, `useUser`):

1. **Sheet:** Continue with Google, Continue with GitHub, or type your email.
2. **Email:** we send a 6-digit code. New addresses are signed up right there, so there's no separate sign-up step.
3. **Google / GitHub:** these go out to the provider and come back to `/sign-in/sso-callback`, which finishes the session and lands on the screen you started from.
4. **You tab:** your name, email and photo come from `useUser`. Sign out uses `useClerk().signOut`.

Old links still work: `/sign-in` and `/sign-up` open the sheet over the target screen, and `/?tab=join&code=…` and `/?kind=house` forward to `/new`.

### Sources

- Apple HIG, Tab bars: "Use a tab bar to support navigation, not to provide actions." https://developer.apple.com/design/human-interface-guidelines/tab-bars
- Android / Material 3 navigation bar: three to five destinations of equal importance. https://developer.android.com/develop/ui/compose/components/navigation-bar
- Splitwise keeps Add expense as a floating button over its tab bar, and its Account tab is the user's avatar. https://ixd.prattsi.org/2023/02/design-critique-splitwise-ios-app-2/
