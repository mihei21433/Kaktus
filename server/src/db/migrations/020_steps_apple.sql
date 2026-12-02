-- Шаги из «Здоровья» на iPhone (HealthKit)
alter table steps drop constraint if exists steps_source_check;
alter table steps add constraint steps_source_check check (source in ('manual', 'screenshot', 'health_connect', 'apple_health'));
