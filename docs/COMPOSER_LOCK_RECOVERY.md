# Generating `composer.lock` before the first commit

`apps/web/composer.lock` is **deliberately absent** from this repository.

It was never written by hand and never copied from another project. The sandbox
this code was authored in lost access to `repo.packagist.org` partway through
(`403 CONNECT tunnel failed`, while `registry.npmjs.org` and `api.github.com`
stayed reachable), so Composer could not resolve dependencies. Fabricating a
lock file would have produced hashes that do not correspond to anything real —
worse than having none.

**Generate it once on a networked development machine, review it, and commit it
before the first push.** Do not generate it for the first time on the VPS.

---

## Why not on the VPS

`composer update` resolves the whole dependency graph afresh and writes a new
lock. Doing that on production means:

- the exact versions running in production were never reviewed or tested;
- a deploy can silently pick up a different minor/patch set than staging;
- a resolver failure leaves production mid-update with no known-good lock;
- the lock — a security-relevant artifact containing package hashes — is
  produced on the least-trusted, least-observed machine you own.

The VPS runs `composer install`, which is deterministic and never changes
versions. That is the whole point of the lock file.

---

## What is already pinned for you

`apps/web/composer.json` sets:

```json
"config": {
    "platform": { "php": "8.4" }
}
```

Composer resolves as if PHP 8.4 were present regardless of the PHP on the
developer's machine, so the lock matches the production VPS. A developer on PHP
8.3 still produces a VPS-correct lock.

The declared requirement stays `"php": "^8.3"` — the code genuinely supports 8.3
and above; the platform config only constrains *resolution*.

### Verified compatibility

The 35 passing tests in this repository were executed on:

| | Version |
|---|---|
| PHP | **8.4.21** |
| Laravel | **13.14.0** (`laravel/framework ^13.8`) |
| PHPUnit | 12.5.x |

Laravel 13 supports PHP 8.3+ and runs on 8.4 — confirmed by execution here, not
by reading a changelog.

A source scan of `app/`, `tests/`, `database/` and `routes/` shows the only
external namespaces referenced are `Illuminate\*`, `Symfony\*` (both provided by
`laravel/framework`) and `PHPUnit\*` (dev). **No undeclared package is used, and
no dependency was copied from `docuflow`.**

---

## Procedure — networked development machine

```bash
cd apps/web

# 1. The manifest itself is well-formed. --no-check-lock is required only
#    because no lock exists yet; this is the one and only time you pass it.
composer validate --no-check-lock

# 2. Resolve and write composer.lock.
composer update --with-all-dependencies --prefer-dist --no-interaction

# 3. Manifest and lock now agree, and the lock is publish-clean.
composer validate --strict

# 4. Install exactly what the lock pins.
composer install --prefer-dist --no-interaction

# 5. Prove the locked set actually works.
php artisan test
```

Expected at step 5: **35 tests passing** at the Slice 1 checkpoint (more as
later slices land — check `HANDOVER.md` for the current figure).

### Review before committing

```bash
# Sanity-check what got locked.
composer show --locked | head -40
composer show --locked | wc -l

# Confirm the resolver honoured the production platform.
php -r '$l=json_decode(file_get_contents("composer.lock"),true);
        echo "platform-overrides: ", json_encode($l["platform-overrides"] ?? []), "\n";
        echo "packages: ", count($l["packages"]), " + ", count($l["packages-dev"]), " dev\n";'

# No abandoned or known-vulnerable packages.
composer audit
```

Check that `platform-overrides` reports `{"php":"8.4"}`. If it is empty, the
`config.platform` block was lost — restore it before committing.

Then commit `composer.lock` **together with** `composer.json`. They are a pair;
committing one without the other is what causes "lock file out of date" failures
in CI.

---

## Docker alternative (no local PHP 8.4 required)

Produces the same lock on any machine with Docker, with nothing installed
locally. The official Composer image ships PHP 8.4 in recent tags — pin the tag
so the result is reproducible.

```bash
cd apps/web

docker run --rm --interactive --tty \
  --volume "$PWD":/app \
  --volume "${COMPOSER_HOME:-$HOME/.composer}":/tmp \
  --user "$(id -u):$(id -g)" \
  composer:2.8 \
  composer update --with-all-dependencies --prefer-dist --no-interaction

docker run --rm --volume "$PWD":/app --user "$(id -u):$(id -g)" \
  composer:2.8 composer validate --strict
```

On Windows PowerShell:

```powershell
cd C:\Arifur-work\BankSheet\SEO-BankSheet\apps\web

docker run --rm -it `
  -v "${PWD}:/app" `
  composer:2.8 `
  composer update --with-all-dependencies --prefer-dist --no-interaction

docker run --rm -v "${PWD}:/app" composer:2.8 composer validate --strict
```

Verify the image's PHP major/minor before trusting the lock:

```bash
docker run --rm composer:2.8 php -v
```

If it is not 8.4.x, the `config.platform` setting still forces 8.4-correct
resolution — that is exactly why it is there — but confirm
`platform-overrides` in the generated lock regardless.

> **File ownership on Linux/macOS:** the `--user "$(id -u):$(id -g)"` flag keeps
> `composer.lock` and `vendor/` owned by you rather than root. Omitting it is the
> usual cause of a lock file you cannot edit afterwards.

---

## About the `vendor/` directory in the authoring sandbox

To run the test suite despite the Packagist blockage, `apps/web/vendor/` was
populated from a local Composer cache and its `installed.json` pruned to the
packages this project actually declares.

That directory is `.gitignore`d and was **not** delivered. It is a local build
artifact, not source. `composer install` regenerates it correctly from the lock.

If you ever see behaviour that disagrees with `composer.json`, delete
`vendor/` and reinstall:

```bash
rm -rf vendor
composer install --prefer-dist --no-interaction
php artisan test
```

---

## CI

`.github/workflows` runs `composer validate --strict` and
`composer install --prefer-dist` on every push. Both fail if the lock is missing
or out of step with the manifest, so this situation cannot silently recur.

---

## VPS — install only, never update

```bash
cd /var/www/seo-banksheet/apps/web
composer install --no-dev --optimize-autoloader --no-interaction
```

`--no-dev` omits PHPUnit, Pint, Faker, Pail and Tinker.
Never run `composer update` there.

Required before this succeeds: `php8.4-bcmath` (needed once Cashier arrives in
Slice 7), plus `php8.4-mbstring`, `php8.4-xml`, `php8.4-curl`, `php8.4-mysql`,
`php8.4-zip` and `php8.4-intl`. See `docs/VPS_DEPLOYMENT.md`.
