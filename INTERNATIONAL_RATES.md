# Automatic international exchange rates

The backend uses the free Fawaz Exchange API, updated daily (not a tick-by-tick market feed). No API key is needed.

- Rates: https://github.com/fawazahmed0/exchange-api (CC0-1.0)
- Primary: jsDelivr's latest USD snapshot; fallback: the provider's Cloudflare Pages endpoint.
- Country mapping: the same provider's country catalog. Only countries with a supported fiat currency are imported. Shared currencies are grouped. Countries with no universal currency or an unsupported code are skipped.
- The worker starts after MongoDB connects, checks for due work every minute and checks the provider hourly. Failed attempts retry after 15 minutes. MongoDB holds the snapshot and a shared lease, so multiple backend instances do not each fetch the feed.
- Existing default currency, inactive states and explicit country assignments are retained. Missing currency rows and unassigned country mappings are added. The default is initialized to BDT (or USD if BDT is unavailable) only when no existing default is present and a new row is created.
- Dashboard refreshes saved rates every minute. Authorized users with both Currency Create and Edit permissions can request a sync, limited to once per minute across backend instances.
- Snapshot publication is a single-document write. The dashboard and withdrawal calculations derive effective anchors from the same USD snapshot, so changing the display default does not mix rate bases. Published snapshots cannot roll back to an older provider date. Historical withdrawals retain their saved amount/currency.
- Supported currencies use automatic rates and cannot be manually overridden. Unsupported custom currencies retain their manual rates.
- If the provider is unavailable, the last successful snapshot remains in use; the dashboard shows failure, rate date, sync time and stale status (over three days). A first-time failure leaves existing manual rates available.

Deploy backend and admin together. No production database has been changed by creating this integration. After deployment, check `/settings/currency` for the first successful sync and imported coverage before using the rates for payouts.
