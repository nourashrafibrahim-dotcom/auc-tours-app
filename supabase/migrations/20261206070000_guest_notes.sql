-- Step 21: "Anything we should know?" at checkout (prototype Booking details).
-- Food needs, mobility, a celebration. Office staff and the trip's guide see it on the guest list.
alter table booking add column if not exists guest_notes text check (guest_notes is null or length(guest_notes) <= 1000);
