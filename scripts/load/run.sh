#!/bin/bash
# run.sh <сценарий> <секунд> <уровни...>  — для каждого уровня: нагрузка + пик памяти/процессора
sc=$1; secs=$2; shift 2
for c in "$@"; do
  rm -f mon.txt; ./mon.sh mon.txt & M=$!
  r=$(PHOTO=photo.jpg node load.mjs $sc $c $secs)
  kill $M; sleep 1
  peak=$(awk 'BEGIN{c=0;m=0}{if($2>c)c=$2; if($3>m)m=$3; if($4>r)r=$4; s+=$2; n++}END{printf "{\"cpuPeak\":%s,\"cpuAvg\":%.2f,\"memPeakMB\":%d,\"rssPeakMB\":%d}", c, s/n, m, r}' mon.txt)
  echo "$r $peak" | tee -a levels.txt
  sleep 5
done
