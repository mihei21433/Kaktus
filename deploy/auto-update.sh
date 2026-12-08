#!/bin/sh
# Автообновление сервера «Кактуса». Запускается cron раз в 2 минуты (ставит install-auto-update.sh).
# Следит за ветками на GitHub, куда попадает только код, прошедший автотесты:
#   production     — сервер (API); перед обновлением — резервная копия базы;
#   production-web — веб-версия приложения (готовые файлы для app.vectorfamily.kz).
# Журнал: /var/log/kaktus-update.log
# Вся логика — в функциях: git может заменить этот файл прямо во время работы.

update_api() {
  git fetch -q origin production
  NEW=$(git rev-parse origin/production)
  CUR=$(cat deploy/.deployed 2>/dev/null || echo нет)
  if [ "${FORCE:-}" != 1 ]; then
    [ "$NEW" = "$CUR" ] && return 0
    [ "$NEW" = "$(cat deploy/.failed 2>/dev/null || true)" ] && return 0
  fi

  echo "$(date '+%F %T') обновление $CUR -> $NEW"
  git reset -q --hard "$NEW"
  cd deploy
  mkdir -p web
  if docker compose ps --status running --services 2>/dev/null | grep -qx db; then
    ./backup.sh || echo "$(date '+%F %T') резервная копия не удалась"
  fi
  # Сборка образа на самом сервере (npm ci, TypeScript, Tesseract) занимает память и процессор так,
  # что сервер переставал отвечать на ~30 минут. Поэтому берём готовый образ, который собрал GitHub,
  # а собираем сами, только если его нет.
  URL="${IMAGE_URL:-https://github.com/mihei21433/Kaktus/releases/download/server-image}/kaktus-api-$NEW.tar.gz"
  TMP=/tmp/kaktus-api-image.tar.gz
  if (curl -fsSL --retry 3 -m 900 -o "$TMP" "$URL" || wget -q -T 60 -O "$TMP" "$URL") 2>/dev/null &&
    docker load -q -i "$TMP" > /dev/null && docker tag kaktus-api:latest "kaktus-api:$NEW"; then
    rm -f "$TMP"
    echo "$(date '+%F %T') готовый образ скачан"
    GIT_SHA=$NEW docker compose up -d --no-build --remove-orphans
  else
    rm -f "$TMP"
    echo "$(date '+%F %T') готового образа нет — собираю на сервере"
    GIT_SHA=$NEW docker compose up -d --build --remove-orphans
  fi
  # Caddyfile подключён файлом: изменения в нём применяем без перезапуска
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile > /dev/null 2>&1 || true

  for i in $(seq 1 45); do
    if docker compose exec -T api wget -qO- http://127.0.0.1:3000/health 2>/dev/null | grep -q "$NEW"; then
      echo "$NEW" > .deployed
      rm -f .failed
      echo "$(date '+%F %T') готово"
      # старые версии образа: работающую docker удалить не даст
      docker images kaktus-api --format '{{.Tag}}' | grep -vx "$NEW" | while read -r t; do docker rmi "kaktus-api:$t" > /dev/null 2>&1 || true; done
      docker image prune -f > /dev/null 2>&1 || true
      cd ..
      return 0
    fi
    sleep 2
  done
  echo "$NEW" > .failed
  echo "$(date '+%F %T') ОШИБКА: новая версия не отвечает. Журнал сервера: cd /opt/kaktus/deploy && docker compose logs --tail 100 api"
  cd ..
  return 1
}

update_web() {
  git fetch -q origin production-web 2>/dev/null || return 0
  W=$(git rev-parse origin/production-web)
  [ "$W" = "$(cat deploy/.web-deployed 2>/dev/null || true)" ] && [ "${FORCE:-}" != 1 ] && return 0
  mkdir -p deploy/web/releases
  D="deploy/web/releases/$W"
  rm -rf "$D" && mkdir -p "$D"
  git archive "$W" | tar -x -C "$D"
  # переключаем ссылку атомарно: открытые страницы не ломаются
  ln -sfn "releases/$W" deploy/web/current.tmp && mv -T deploy/web/current.tmp deploy/web/current
  echo "$W" > deploy/.web-deployed
  echo "$(date '+%F %T') веб-версия обновлена: $W"
  # храним три последние версии
  ls -1t deploy/web/releases | tail -n +4 | while read -r old; do rm -rf "deploy/web/releases/$old"; done
}

main() {
  set -eu
  cd /opt/kaktus
  exec 9>/tmp/kaktus-update.lock
  flock -n 9 || exit 0
  rc=0
  update_api || rc=1
  update_web || echo "$(date '+%F %T') веб-версию обновить не удалось"
  return $rc
}
main "$@"
exit $?
