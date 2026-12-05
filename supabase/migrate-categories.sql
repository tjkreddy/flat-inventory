-- Normalize legacy category values to the canonical type list used for grouping.
-- Safe to re-run. Canonical types:
--   Vegetables, Fruits, Dairy, Drinks, Instant & Ready, Snacks, Meat,
--   Grains & Staples, Frozen, Household, Personal Care, Other

update public.inventory set category = 'Fruits'     where category = 'Produce (Fruit)';
update public.inventory set category = 'Vegetables' where category = 'Produce (Vegetable)';
update public.inventory set category = 'Drinks'     where category = 'Beverages';

-- Collapse any unknown/blank categories into Other.
update public.inventory
set category = 'Other'
where category is null
   or trim(category) = ''
   or category not in (
     'Vegetables', 'Fruits', 'Dairy', 'Drinks', 'Instant & Ready', 'Snacks',
     'Meat', 'Grains & Staples', 'Frozen', 'Household', 'Personal Care', 'Other'
   );
