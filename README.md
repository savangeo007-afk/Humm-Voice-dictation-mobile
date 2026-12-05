# Humm Voice Dictation Mobile - Implemented Screens Reference

This document lists the screens currently implemented in code, including:
- screen order/flow
- buttons and actions
- major UI components used
- spacing/padding on each screen
- code references (file + line ranges)

Android dictation and translation start from the floating pill. When online, the microphone starts while Humm checks the plan directly with Supabase. Offline recording uses the last verified plan. See the [Android v4.1 pipeline diagram](docs/humm-core-transcription-pipeline-v4.1.svg) and its [Mermaid source](docs/humm-core-transcription-pipeline-v4.1.mermaid).

## Spacing Scale Used Across Screens

Defined in `src/theme/index.ts`:
- `xs = 4`
- `sm = 8`
- `md = 12`
- `lg = 16`
- `xl = 24`
- `xxl = 32`
- `xxxl = 48`

Reference: `src/theme/index.ts` (lines 31-39).

---

## 1) Actual Screen Order

### A. App launch and onboarding flow order

1. `Splash`
2. `GetStarted`
3. `AboutYou`
4. `LanguageHub`
5. `Auth`
6. `Welcome`
7. `MainApp`

The five onboarding screens use consecutive step indicators. Signing in or skipping goes directly to Welcome with the selected profile and languages.

### B. Main app tab order

1. **Home**
2. **Dictionary**
3. **Contexts**
4. **Settings**

The in-app tab bar is defined in `src/screens/MainAppScreen.tsx`.

### C. Settings sub-screen order (from Settings Hub menu)

1. `PersonalDetails`
2. `FloatingPillRepair` (Android)
3. `ManageHummKeyboard` (Android)
4. `Billing`
5. `AdvancedSettings`

---

## 2) Screen-by-Screen UI, Buttons, and Spacing

## 2.1 Splash (`src/screens/SplashScreen.tsx`)

**Buttons**
- None.

**UI Components**
- `View`, `StatusBar`, `HummLogo`.

**Spacing / layout**
- Full-screen centered content: `flex:1`, `alignItems:'center'`, `justifyContent:'center'`.
- No explicit padding on this screen.
- Reference: lines 29-35.

---

## 2.2 Get Started (`src/screens/onboarding/GetStartedScreen.tsx`)

**Buttons**
- `Continue` -> navigates to `AboutYou` (lines 23-27).

**UI Components**
- `StepIndicator`, `HummLogo`, `MorphicButton`, `SafeAreaView`, `StatusBar`.

**Spacing / layout**
- Container: `paddingHorizontal: xl (24)` (line 37).
- Header: `paddingTop: lg (16)` (line 40).
- Footer: `paddingBottom: xxl (32)` (line 48).
- Logo area centered via `flex:1`, `justifyContent:'center'`, `alignItems:'center'` (lines 43-45).

---

## 2.3 About You (`src/screens/onboarding/AboutYouScreen.tsx`)

**Buttons**
- `Back` -> `navigation.goBack()` (lines 61-65).
- `Continue` -> `LanguageHub` with `{name, age}` (lines 68-74), disabled unless name exists.

**UI Components**
- `StepIndicator`, two `MorphicInput` fields (`Your Name`, `Your Age`), `ScrollView`, two `MorphicButton`s.

**Spacing / layout**
- Container: `paddingHorizontal: xl (24)` (line 87).
- Header top: `lg (16)` (line 90).
- Scroll content: `paddingTop: xxl (32)`, `paddingBottom: xl (24)` (lines 96-97).
- Subtitle bottom spacing: `xxl (32)` (line 109).
- Each input block bottom: `xl (24)` (line 112).
- Footer bottom: `xxl (32)` (line 115).
- Button row gap: `md (12)` (line 119).
- Button width ratio: back `flex:1`, next `flex:2` (lines 121-126).

---

## 2.4 Language Hub (`src/screens/onboarding/LanguageHubScreen.tsx`)

**Buttons**
- `Back` -> previous screen (lines 191-195).
- `Continue` opens `Auth` with `{name, age, languages}` after at least one language is selected.
- Language chips are pressable selections via `LanguageChip` (lines 172-178).

**UI Components**
- `StepIndicator`, title/subtitle, `MorphicInput` search, `ScrollView` language chip grid, selected-count text, footer action row.

**Spacing / layout**
- Container: `paddingHorizontal: xl (24)` (line 221).
- Header top: `lg (16)` (line 224).
- Title top: `xxl (32)`; title bottom: `sm (8)` (lines 230-231).
- Subtitle bottom: `lg (16)` (line 237).
- Search block bottom: `lg (16)` (line 240).
- Chip grid gap: `sm (8)` and bottom padding `lg (16)` (lines 248-249).
- Selected-count vertical padding: `sm (8)` (line 256).
- Footer bottom: `xxl (32)` (line 259).
- Button row gap: `md (12)` (line 263), with `flex 1:2` split (lines 265-269).

---

## 2.5 Auth (`src/screens/onboarding/AuthScreen.tsx`)

**Buttons**
- `Continue with Google` opens Welcome after sign-in.
- `Skip for now` saves a local profile and opens Welcome.

**UI Components**
- `StepIndicator`, `HummLogo`, title/subtitle, optional loader/error text, two `MorphicButton`s.

**Spacing / layout**
- Container: `paddingHorizontal: xl (24)` (line 114).
- Header top: `lg (16)` (line 117).
- Logo bottom margin: `xxl (32)` (line 125).
- Title bottom margin: `sm (8)` (line 131).
- Footer bottom: `xxl (32)` (line 141).
- Loader and error bottom margin: `lg (16)` (lines 144, 151).
- Skip button top margin: `md (12)` (line 154).

---

## 2.6 Welcome (`src/screens/onboarding/WelcomeScreen.tsx`)

**Buttons**
- `Let's Go` -> marks onboarding complete and resets to `MainApp` (lines 21-26, 65-69).

**UI Components**
- `StepIndicator`, success `CheckCircle`, title/subtitle, `MorphicCard` summary.

**Spacing / layout**
- Container: `paddingHorizontal: xl (24)` (line 79).
- Header top: `lg (16)` (line 82).
- Success icon bottom margin: `xxl (32)` (line 90).
- Title bottom margin: `sm (8)` (line 97).
- Subtitle bottom margin: `xxxl (48)` (line 104).
- Summary card padding: `xl (24)` (line 109).
- Summary row vertical padding: `sm (8)` (line 115).
- Divider vertical margin: `sm (8)` (line 130).
- Footer bottom: `xxl (32)` (line 133).

---

## 2.7 Main App Container (`src/screens/MainAppScreen.tsx`)

The in-app tab bar switches between Home, Dictionary, Contexts, and Settings.

---

## 2.8 Home (Primary Key Screen) (`src/screens/HomeScreen.tsx`)

Home displays dictation status, usage stats, and saved transcriptions. Tap a transcript to copy it, or open its menu to copy or delete it.

---

## 2.9 Custom Dictionary (Secondary Key Screen) (`src/screens/CustomDictionaryScreen.tsx`)

**Buttons**
- Header: `Add Word` (lines 90-95).
- Bottom sheet: `Save` (lines 138-142).
- Delete sheet: `Cancel` and `Delete` (lines 154-164).
- Per-entry edit/delete comes from `DictionaryCard` props (lines 106-111).

**UI Components**
- Header title/subtitle, add button, dictionary list or empty message, two `MorphicBottomSheet` modals, two `MorphicInput`s for wrong/correct words.

**Spacing / layout**
- Scroll content: horizontal `xl (24)`, top `lg (16)` (lines 180-181).
- Header bottom margin: `xxl (32)` (line 187).
- Header text right margin: `lg (16)` (line 191).
- Title bottom margin: `xs (4)` (line 197).
- Empty state vertical padding: `xxxl (48)` (line 205).
- Bottom spacer: height `100` (line 215).
- Sheet title bottom: `xl (24)` (line 221).
- Sheet input block gap: `lg (16)` and bottom margin `xl (24)` (lines 224-225).
- Delete text bottom margin: `xl (24)` (line 231).
- Delete actions gap: `md (12)` (line 237).

---

## 2.10 Personal Contexts (`src/screens/PersonalContextsScreen.tsx`)

**Buttons**
- Header: `Add Context` (lines 90-95).
- Bottom sheet: `Save` (lines 139-143).
- Delete sheet: `Cancel`, `Delete` (lines 155-165).
- Per-entry edit/delete from `ContextCard` callbacks (lines 106-111).

**UI Components**
- Same structural pattern as Custom Dictionary, but fields are trigger phrase + snippet.

**Spacing / layout**
- Scroll content: horizontal `xl (24)`, top `lg (16)` (lines 181-182).
- Header bottom margin: `xxl (32)` (line 188).
- Header text right margin: `lg (16)` (line 192).
- Title bottom margin: `xs (4)` (line 198).
- Empty state vertical padding: `xxxl (48)` (line 206).
- Bottom spacer: height `100` (line 217).
- Sheet title bottom margin: `xl (24)` (line 223).
- Sheet inputs gap `lg (16)` and bottom margin `xl (24)` (lines 226-227).
- Delete actions gap: `md (12)` (line 239).

---

## 2.11 Settings Hub (`src/screens/SettingsHubScreen.tsx`)

Menu cards open Personal Details, Floating Pill, Manage Humm Keyboard, Billing & Subscriptions, and Advanced Settings. Sign out sits below the menu and account sync actions.

---

## 2.12 Personal Details (`src/screens/settings/PersonalDetailsScreen.tsx`)

**Buttons**
- Back icon button (`Pressable`) (lines 42-47).
- Save applies edits to personal details.

**UI Components**
- Header with back + title, two `MorphicInput`s (name/age), optional language chips section.

**Spacing / layout**
- Scroll content: horizontal `xl (24)`, top `lg (16)` (lines 93-94).
- Header gap `lg (16)`, bottom margin `xxl (32)` (lines 99-100).
- Form field gap: `xl (24)` (line 116).
- Languages section top margin: `xxl (32)` (line 119).
- Languages label bottom margin: `md (12)` (line 125).
- Chips gap: `sm (8)` (line 130).
- Chip padding: vertical `sm (8)`, horizontal `lg (16)` (lines 135-136).

---

## 2.13 Advanced Settings (`src/screens/settings/AdvancedSettingsScreen.tsx`)

Privacy Mode controls cloud history. Sound feedback and Haptic feedback are account preferences.

---

## 2.14 Billing & Subscriptions (`src/screens/settings/BillingScreen.tsx`)

**Buttons**
- Back icon button (lines 42-47).
- Premium state: `Manage Subscription` (lines 77-81).
- Free state: `Upgrade to Premium` (lines 130-133).

**UI Components**
- Header, plan status cards, detail rows with dividers, feature comparison table (free vs premium).

**Spacing / layout**
- Scroll content: horizontal `xl (24)`, top `lg (16)`, bottom `xxxl (48)` (lines 150-152).
- Header gap `lg (16)`, bottom margin `xxl (32)` (lines 157-158).
- Premium section gap `xl (24)` (line 175).
- Plan card vertical padding `xxl (32)` (line 179).
- Plan badge vertical padding `sm (8)`, horizontal `xl (24)`, bottom margin `md (12)` (lines 184-186).
- Detail row vertical padding `md (12)` (line 205).
- Free section gap `xl (24)` (line 222).
- Free plan card vertical padding `xxl (32)` (line 225).
- Comparison header/row padding vertical `md (12)`, horizontal `lg (16)` (lines 250-251, 257-258).

---

## 3) Key Screen Formatting (Requested)

1. **Home page (primary)** -> implemented as `HomeContent` and rendered when active tab is `home`.
   - References: `src/screens/MainAppScreen.tsx` (lines 22-23), `src/screens/HomeScreen.tsx`.

2. **Secondary: Custom Dictionary** -> implemented as `CustomDictionaryContent` and rendered when active tab is `dictionary`.
   - References: `src/screens/MainAppScreen.tsx` (lines 24-25), `src/screens/CustomDictionaryScreen.tsx`.

3. **Then Personal Contexts**
   - References: `src/screens/MainAppScreen.tsx` (lines 26-27), `src/screens/PersonalContextsScreen.tsx`.

4. **Then Settings Hub**
   - References: `src/screens/MainAppScreen.tsx` (lines 28-29), `src/screens/SettingsHubScreen.tsx`.

---

## 4) Note on Navigation Implementation Status

`src/navigation/types.ts` and all screen components are implemented, but there is currently no dedicated stack navigator file in `src/navigation/` wiring all screens together. The onboarding and settings route usage is already present inside screen `navigation.navigate(...)` calls and route typings.

