Hum: Premium Voice-to-Action Specification

1. Executive Summary

Humm is a voice transcription utility. Android supports dictation and translation through its floating pill, with profile, language preferences, personalization, and saved transcription history in the app.

2. The User Experience (UX) Architecture

2.1 The "Morphic" Design Language

The UI follows an Elevated Dark Morphic aesthetic. This moves beyond flat design by giving every element physical weight:

Surfaces: Deep charcoal (#121212) backgrounds with elevated cards in #1E1E1E and secondary surfaces in #2A2A2A.

Depth: Elements use 1px borders (#333333) and subtle shadows/glows to appear embossed, layered, and tactile.

Fluidity: All interactions use spring physics (Damping: 18, Stiffness: 120). Transitions must feel like a single continuous "morph."

No Emojis: Only professional vector icons (Lucide/Phosphor) are permitted.

2.2 Global Navigation: The Floating Pill

A bottom-docked, pill-shaped navigation bar persists across the app.

Skeuomorphic Animation: Icons physically "depress" into the pill when tapped.

Expansion: On the Home screen, the pill can expand into a control center for status monitoring.

3. Mobile Dictation

The Android floating pill starts recording as soon as microphone access is available. When online, it checks plan and wallet eligibility directly with Supabase at the same time. Live admission runs independently, so an admitted stream can start sending buffered audio while the plan check is pending. A confirmed Free plan or insufficient credit stops the recording and shows the relevant wallet message.

Humm saves the latest verified plan for the account and backend on the device. It attempts to refresh every five seconds while Android permits the app or accessibility service to run, with refreshes on sign-in, reconnect, and confirmed purchases. Offline recording requires a verified eligible plan. Finished offline audio goes into the encrypted queue and is checked by the backend before processing.

Finish stops the microphone immediately. If live streaming cannot continue or Privacy Mode is on, the completed recording is checked before batch admission. Results are settled before insertion, with a local copy available through history according to Privacy Mode.

See the [Android v4.1 pipeline diagram](humm-core-transcription-pipeline-v4.1.svg), its [Mermaid source](humm-core-transcription-pipeline-v4.1.mermaid), and the [Windows v4 reference](humm-core-transcription-pipeline-v4.mermaid).

4. Storage and Privacy

Saved transcripts retain their original engine metadata. Home reads saved history and allows users to copy or delete entries. Privacy Mode controls cloud history storage.

5. Personalization

Custom dictionary entries and personal contexts apply to transcription and translation.

6. Development Standards

Version: React Native 0.73+ (New Architecture).

Motion: react-native-reanimated for all Morphic transitions.

Audio: react-native-sound for a "Success Chime" on final text injection.


High-End UI/UX & Motion System

Color Theme: Elevated Dark.

Background: #121212 (Deep Charcoal).

Surfaces/Cards: #1E1E1E primary cards and #2A2A2A secondary cards.

Borders: #333333 (Muted Graphite).

Accent Orange: #FF9500 (Primary action, active state, highlight).

Accent Green: #34C759 (Ready, success, and performance state).

Text: #FFFFFF (Primary), #888888 (Secondary).

Typography: * Headers: Anton (Bold, impactful).

Body: Inter (clean UI sans serif).

Visual Style: * Glassmorphism & Neumorphism: Subtle depth using blurs and soft shadows.

Curved Edges: No sharp corners; use consistent high-radius rounding for all containers and modals.

Custom Components: No standard "Ugly" React Native Modals. Use custom-built bottom sheets and animated overlays.

Motion: * Spring Physics: All animations must use premium spring damping (no linear transitions).

Smooth Transitions: Page-to-page sliding and element morphing.

Haptic Feedback: Premium touch effects on all interactions.

Tech Stack

Frontend: React Native + TypeScript + react-native-reanimated (for Morphic motion).

Backend: Supabase.

IAP: react-native-iap for Premium features.

Speech-to-text engine: Soniox with Deepgram fallback.

Android Permission & Consent Flow

Android dictation uses a dedicated consent flow for these permissions:

Explanation: High-clarity text on why we need specific access.

Action: Clicking "Configure" triggers a sequence taking the user to:

Display Over Other Apps (SYSTEM_ALERT_WINDOW for the Floating Pill).

Accessibility (to detect the active editor and insert final text).

Microphone Access (RECORD_AUDIO).

Notification Access (For the fallback/retry chips).

Battery Optimization: Requesting "Unrestricted" to prevent the background engine from being killed.

Screen Architecture & User Flow (Comprehensive)

The application consists of a strictly ordered Onboarding Phase, followed by a Main Application accessible via a Floating Pill Navigation Bar.

Phase 1: Onboarding

Get Started, About You, Languages, Sign In, and Welcome. Both sign-in and skip carry forward the chosen profile and languages.

Phase 2: Main Application (Floating Pill Navigation)

After onboarding, the user enters the main app. Navigation is handled by a bottom-docked, floating pill-shaped bar with skeuomorphic depth containing icons for the main features.

Home Page (Dashboard & Feed):

Top Dashboard (4 Morphic Chips):

Total Words: Lifetime word count (increments in real-time).

Apps: Number of different applications the user has auto-pasted into.

WPM: Real-time Words Per Minute calculation.

Languages Spoken: A header with a chip showing detected languages using a dotted color indicator and small font.

Transcription Feed: * Lifetime history separated by single-line dividers.

Interactions: Tapping the text directly triggers a "Tap the text to copy" action. Each entry has a menu with Copy and Delete.

Custom Dictionary:

Purpose: A personalized collection to fix recurring transcription errors (e.g., correcting "Cloud" to "Claude").

UI: Card format. Users add the correct spelling for frequently misunderstood words. The AI engine uses this to automatically correct future transcriptions.

Personal Contexts:

Purpose: Keyword-to-snippet mapping.

Action: Users can add specific phrases. For example, setting "use my email" to map to "user@example.com". When the user says the trigger phrase, the app pastes the mapped snippet.

Main Settings Hub:

UI: Central routing for app configurations.

Privacy Mode, Sound feedback, and Haptic feedback are available in Advanced Settings.

Setting Privacy Mode to on keeps new entries out of cloud history. Existing cloud history is retained.

Phase 3: Settings Sub-Screens

Accessible from the Main Settings Hub.

Personal Details:

UI: Full-screen page displaying Name, Age, and Languages used.

Interaction (One-Click Edit): No explicit "Save" buttons. When the user taps their name, the keyboard pops up; typing automatically and instantly saves the new data to the database.

Manage Humm Keyboard opens the same Android keyboard setup screen used during onboarding.

My Billing & Subscriptions:

Action: If the user is on a free tier, tapping this routes them directly back to the paywall.tsx screen to upgrade. Displays current subscription status for premium users.

Implementation Rules

Transition: Use react-navigation with custom shared-element transitions where possible.

Toggles: Use custom animated pill switches, not the native Switch component.

Data Integrity: The Dashboard chips (Words, Apps, WPM) and History Feed must only display real data synced from the Supabase database.

When the original editor remains active, Android attempts to insert the text there. Queued recordings are retried when the backend is reachable. Saved text can be copied from Home.
