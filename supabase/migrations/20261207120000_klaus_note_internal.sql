-- Step 36: the sample note on Klaus's remedy request was written for staff ("Proposing a free airport transfer"),
-- so it is an internal note and not shown to Klaus in his Messages.
update request_update set internal = true
 where not internal and staff_id is not null and body like 'Klaus scored the trip 2 of 5 because the pick-up was 40 minutes late.%';
