# Running Shangri-la PMS on the office NAS

The system runs on the NAS in a **Docker container**. Everyone in the office then opens it in a browser at `http://<NAS-IP>:3000`. Nothing needs to be installed on the engineers' PCs.

The database and its daily backups are stored in a normal folder on the NAS (`data/`), so the NAS's own backup tools and snapshots protect them.

## 1. Check the NAS can run containers

| NAS | App to use | Notes |
|---|---|---|
| Synology (DSM 7.2+) | **Container Manager** (Package Center) | Intel/AMD models and most ARM64 "plus" models are supported; the budget "j" models are not. |
| QNAP (QTS / QuTS hero) | **Container Station** (App Center) | Most x86 and ARM64 models are supported. |
| TrueNAS SCALE, Unraid, OpenMediaVault | Built-in Docker / Apps | Use the `docker-compose.yml` as-is. |

If the NAS can't run containers, run the app on any always-on office PC instead (see the README). Keep the `data` folder **on that PC's own disk**: SQLite databases must not sit on a network share. You can still point the backups at the NAS (step 5).

Also give the NAS a **fixed IP address** (a DHCP reservation in your router) so the link doesn't change.

## 2. Copy the app to the NAS

Create a folder on the NAS, for example `docker/shangrila-pms` on Synology or `Container/shangrila-pms` on QNAP. Put the contents of this repository in it, either by downloading the ZIP from GitHub and extracting it there, or by running `git clone` over SSH.

The folder should contain `Dockerfile`, `docker-compose.yml`, `server.js`, `public/`, and so on.

## 3. Edit `docker-compose.yml`

```yaml
    environment:
      TZ: Asia/Kolkata              # your office time zone (decides what "today" is for day-end notes)
      ADMIN_EMAIL: you@yourfirm.com # first admin login
      ADMIN_PASSWORD: something-strong
```

`ADMIN_EMAIL` and `ADMIN_PASSWORD` are used only the first time the app starts, while the database is empty. If you want a different port than 3000, change the left-hand number in `"3000:3000"`, for example `"8090:3000"`.

## 4. Start it

**Synology (Container Manager):**
1. Go to **Project → Create**.
2. Name it `shangrila-pms` and set **Path** to the folder from step 2.
3. It detects `docker-compose.yml`. Choose **Use existing docker-compose.yml**, then click **Next** and **Done**. It builds the image (takes a few minutes the first time) and starts it.

**QNAP, or any NAS with SSH access:**
```bash
cd /share/Container/shangrila-pms      # Synology: cd /volume1/docker/shangrila-pms
sudo docker compose up -d --build      # older systems: sudo docker-compose up -d --build
```

Then open `http://<NAS-IP>:3000`, log in with the admin account, change its password under **Account**, and add your team under **Team**.

If the page doesn't load, check that the NAS firewall allows port 3000 from the office network.

## 5. Backups

- The app saves a copy of the database **every day** to `data/backups/` and keeps the last 30. Change the number with `BACKUP_KEEP`.
- Admins can see the backups and make one on demand under **Team → Database backups**, for example before a big change.
- **Also back up the whole `data/` folder off the NAS**: Synology Hyper Backup, QNAP HBS 3, a USB drive, or the cloud. If the NAS disks fail, copies kept on the same NAS are lost with them.

To store the daily copies in a different NAS folder, add a second volume and point `BACKUP_DIR` at it:

```yaml
    environment:
      BACKUP_DIR: /backups
    volumes:
      - ./data:/app/data
      - /volume1/Backups/pms:/backups
```

### Restoring a backup
1. Stop the container.
2. In `data/`, rename `pms.db` to something else, and delete `pms.db-wal` and `pms.db-shm` if they exist.
3. Copy the backup you want, for example `data/backups/pms-2026-12-08.db`, to `data/pms.db`.
4. Start the container.

## 6. Updating to a new version

Replace the app files in the NAS folder with the new version. **Keep the `data/` folder.** Then rebuild:
- Synology: open the project, click **Action → Build**.
- Over SSH: `sudo docker compose up -d --build`.

The database is upgraded automatically on start. Make a backup first (Team → **Back up now**).

## 7. Optional extras

- **A friendly address with HTTPS.** On Synology, open **Control Panel → Login Portal → Advanced → Reverse Proxy**. Map, for example, `https://pms.yourfirm.local` to `http://localhost:3000`. QNAP has a similar reverse-proxy setting.
- **Working from home.** Use the NAS's VPN Server package (or your router's VPN) instead of opening port 3000 to the internet.
- **Project folders on the NAS.** Each project has a **"Project folder on NAS"** field, for example `\\NAS\Projects\SE-2401`. It shows on the project page with a **copy path** button; paste the path into Windows Explorer to open the folder. Browsers block web pages from opening network folders directly, so the path is copied rather than linked.
