# Dashboard

Read-only operational summaries for the management workspace.

`GET /api/v1/dashboard/overview?days=7|30|90` defaults to 30 days.
Requires an active `admin` or `artisan` account. Workshop identity comes from
the authenticated account; callers cannot select another workshop.

The response includes `role`, `generatedAt`, `workshopName`, `period`, `metrics`,
`trend`, `statusBreakdown`, `attention`, `pending`, and `recentOrders`.

- Snapshot metrics and status counts cover all matching orders, independently
  of the 200-record order-list limit and the selected chart period.
- Day buckets use `Asia/Ho_Chi_Minh` and include zero-activity days.
- Requests count their first committed `sent` history entry. Admin delivery
  counts use the first `delivered` entry, so repeated history entries count once.
- Artisan completions count batches linked to that workshop's `ready`
  allocation; unlinked staged batches and other workshops are excluded.
- Artisan production stages and quantities come from their own allocation.
  Losing bids never count as work in production or completed work.
- Production deadlines exclude finished allocations. The attention list covers
  overdue work, deadlines within seven days, work awaiting a start, and open
  requests awaiting the artisan's bid. Recent work and deadline lists are capped
  at six entries each; aggregate totals are not capped.
- Responses contain no customer contact details, bids or private journals.

No writes, schema changes, mail dispatch or order transitions occur here.

Validation: `npm run build:api`, then `node --test test/dashboard.test.cjs`
against local MongoDB. The suite uses and drops its own unique test database.
