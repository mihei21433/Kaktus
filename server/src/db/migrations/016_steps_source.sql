-- Откуда пришли шаги: из телефона (Health Connect — Samsung Health, Google Fit, браслеты), со скриншота или вручную
alter table steps add column source text not null default 'manual' check (source in ('manual', 'screenshot', 'health_connect'));
-- Приложение-источник в Health Connect, например com.sec.android.app.shealth
alter table steps add column origin text;
