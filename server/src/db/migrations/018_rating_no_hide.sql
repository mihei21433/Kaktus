-- Скрываться из рейтинга больше нельзя: в рейтинге потока все участники
update users set hide_from_rating = false where hide_from_rating;
