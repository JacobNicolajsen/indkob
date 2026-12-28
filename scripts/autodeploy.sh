#!/bin/bash
# Auto-deploy: køres af cron hvert 5. minut på serveren.
# Henter nye commits fra GitHub; ved ændringer opdateres koden og appen genstartes.
# Opsætning i cPanel → Cron Jobs:
#   */5 * * * * /bin/bash $HOME/repositories/indkob/scripts/autodeploy.sh >> $HOME/autodeploy.log 2>&1

cd "$HOME/repositories/indkob" || exit 1

git fetch -q origin main || exit 1
LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse origin/main)

# Seneste commit der er deployet HELT færdig. Fejler npm install, bliver filen
# stående på den gamle commit, og næste kørsel prøver igen.
STATE=tmp/deployed-commit
mkdir -p tmp
[ -s "$STATE" ] || echo "$LOCAL" > "$STATE"
DEPLOYED=$(cat "$STATE")
[ "$DEPLOYED" = "$REMOTE" ] && [ "$LOCAL" = "$REMOTE" ] && exit 0

echo "=== $(date '+%F %T') deploy $DEPLOYED -> $REMOTE"
# npm install på serveren kan ændre package-lock.json, og så nægter git at opdatere den.
# Filen fra GitHub er altid den rigtige.
git checkout -- package-lock.json
git merge --ff-only origin/main || exit 1

# npm install kun når package.json/package-lock.json er ændret (kør i nodevenv)
if git diff --name-only "$DEPLOYED" HEAD | grep -q '^package'; then
  source "$HOME"/nodevenv/repositories/indkob/*/bin/activate 2>/dev/null
  if ! npm install --omit=dev; then
    echo "=== npm install fejlede — appen genstartes ikke, prøver igen om lidt"
    exit 1
  fi
fi

# Genstart: restart.txt virker ikke på denne host — dræb lsnode, den respawner
pkill -9 -f lsnode || true
git rev-parse HEAD > "$STATE"
echo "=== deploy færdig"
