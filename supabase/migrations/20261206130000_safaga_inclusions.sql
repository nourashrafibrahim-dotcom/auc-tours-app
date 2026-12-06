-- Step 28: what the Safaga black sand therapy trip includes, from the approved prototype's tour page
-- (D-details: "inc" and "exc" for the Health trip). The live tour had none, so its page showed an empty list
-- and the new publish checks would not let it be saved. Adds them only when the tour has none yet.
insert into tour_inclusion(tour_id, included, sort_order, item)
select o.id, x.included, x.sort_order, x.item
from tour o
cross join (values
  (true, 1, 'Airport pick-up and drop-off'),
  (true, 2, 'Hotel, 13 nights, half board'),
  (true, 3, 'Doctor check-in and daily supervision'),
  (true, 4, 'Daily sand and sea sessions'),
  (false, 1, 'Flights to Hurghada'),
  (false, 2, 'Tips')) as x(included, sort_order, item)
where o.code = 'he' and not exists (select 1 from tour_inclusion i where i.tour_id = o.id);
