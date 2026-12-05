-- White & Black Desert: Day 2 stops (the tour page and the guide's milestones had Day 1 and Day 3 only).
-- Day 3 keeps its row (milestones may point at it) and moves to the end.
update tour_itinerary_day set sort_order = 8 where tour_id = (select id from tour where code = 'wb') and sort_order = 4 and day_label = 'Day 3';
insert into tour_itinerary_day(tour_id, sort_order, day_label, title, detail)
select o.id, v.n, 'Day 2', v.title, v.detail from tour o, (values
  (4, 'Sunrise at camp', 'Breakfast as the sun comes up over the chalk formations'),
  (5, 'Morning, Crystal Mountain and Agabat valley', 'Short 4x4 drive to the quartz ridge and the valley of white cliffs'),
  (6, 'Afternoon, White Desert walk', 'Guided walk among the mushroom and chicken rocks, time to rest in the shade'),
  (7, 'Evening, second night at camp', 'Dinner by the fire, stars, early night before the drive back')) as v(n, title, detail)
where o.code = 'wb' and not exists (select 1 from tour_itinerary_day d where d.tour_id = o.id and d.day_label = 'Day 2');
update tour set itinerary = (select string_agg(title, '; ' order by sort_order) from tour_itinerary_day where tour_id = tour.id), updated_at = now() where code = 'wb';
