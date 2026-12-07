-- Папка VP: цифры потока в тексте — метками; приложение подставляет номер из названия потока.
-- {N} — номер потока, {N+1} и {N+2} — следующих.
update folder_sections set
  title = regexp_replace(title, '(vector pro)\s+61', '\1 {N}', 'gi'),
  body = regexp_replace(regexp_replace(regexp_replace(regexp_replace(body,
    '(vector pro)\s+61', '\1 {N}', 'gi'),
    '(vector)\s+62(\s+и\s+)63', '\1 {N+1}\2{N+2}', 'gi'),
    '(vector)\s+62\M', '\1 {N+1}', 'gi'),
    '(vector)\s+63\M', '\1 {N+2}', 'gi');
