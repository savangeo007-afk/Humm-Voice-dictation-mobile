# Mobile backend

Humm Mobile uses Supabase project `xuywudntgfvuxunkdnlo` for authentication, settings, personalization, and saved transcript history. Client builds use a publishable key. Service credentials belong in Supabase secrets.

Android dictation uses the shared v4 functions. Standard captures stream through `stream-session` and `stream-transcribe`, with `transcribe` and `translate` available for batch recovery. Each recording has its own usage ID across retries, so concurrent recordings on an account can settle independently against the shared wallet.

Privacy Mode uses batch processing. The app saves the final text and signed receipt in its encrypted outbox before settling usage. The receipt can be retried, and Supabase retains only settlement metadata for that recording. Private transcript history stays on the phone. Previously saved account history remains available.
