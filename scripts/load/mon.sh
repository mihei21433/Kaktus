#!/bin/sh
# Раз в секунду: память всей «копии сервера» (МБ), процессор (ядер), память по контейнерам
OUT=$1; prev=$(cat /sys/fs/cgroup/cpuacct/vps/cpuacct.usage); pt=$(date +%s%N)
while true; do sleep 1
  now=$(cat /sys/fs/cgroup/cpuacct/vps/cpuacct.usage); t=$(date +%s%N)
  cpu=$(awk "BEGIN{printf \"%.2f\", ($now-$prev)/($t-$pt)}"); prev=$now; pt=$t
  mem=$(( $(cat /sys/fs/cgroup/memory/vps/memory.usage_in_bytes) / 1048576 ))
  rss=$(( $(grep -w total_rss /sys/fs/cgroup/memory/vps/memory.stat | awk '{print $2}') / 1048576 ))
  echo "$(date +%s) $cpu $mem $rss" >> $OUT
done
