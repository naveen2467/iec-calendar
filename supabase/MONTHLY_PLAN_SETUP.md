# Monthly planning workflow

Apply `migrations/20261229_monthly_plan_workflow.sql` in the Supabase SQL Editor, or run `npx supabase db push` after linking the project. The migration creates the status table used to persist monthly drafts and confirmed-plan locks.

Daily plan entries are saved to `daily_logs` as they are entered. **Save draft** records the month as a resumable draft; choosing **Monthly Plan** later resumes the most recently saved draft. A monthly plan can be previewed and confirmed only after every working day has a planned process. Sundays and dates in the Holidays data are excluded.

After confirmation, the app prevents plan changes. An admin can reopen the month from the Monthly Plan screen. Implementation entries remain editable for today and the previous six calendar days.
