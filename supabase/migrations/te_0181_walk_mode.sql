-- te_0181: Walk (the user, 2 Dec 2026: "can we add walk mode? and will map recognise it?" — "add walk").
--
-- A ride on foot where no vehicle goes, like Pamba to Sannidhanam at Sabarimala: the road map stopped at the road's
-- end (0.8 km) when the trek path is about 4.4 km. Walk takes its km from the footpaths, and pays nothing (no fare, no
-- km rate): recorded so the claim and the manager see the trek. Shown to the test logins first (the app).
-- The day's save already works a ride's amount as km x rate for bike and car, else the fare: a walk has none, so ₹0.

alter table public.te_rides drop constraint if exists te_rides_mode_check;
alter table public.te_rides add constraint te_rides_mode_check
  check (mode in ('bike', 'car', 'bus', 'train', 'metro', 'auto', 'taxi', 'taxi_bike', 'flight', 'walk'));
