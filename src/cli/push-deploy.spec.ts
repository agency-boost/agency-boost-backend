import { spawnSync } from 'node:child_process';
import { createECDH } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { vapidKeys } from '../../test/push-office';

const DEPLOY = join(__dirname, '../../deploy');
const LIB = join(DEPLOY, 'bin/lib.sh');
const VAPID_SH = join(DEPLOY, 'gcp/vapid.sh');

/**
 * A stand-in for `gcloud`, first on a PATH that holds nothing else but node and the system's tools — never the real
 * one. It writes each call's arguments to `calls`, answers `secrets versions access` as `ACCESS` says, `describe` and
 * `versions list` as `EXISTS` and `VERSIONS` say, and copies what `versions add --data-file=` is given to `added`.
 */
const GCLOUD = `#!/bin/bash
printf '%s\\n' "$*" >>"$STUB/calls"
case "$1 $2" in
  "secrets versions")
    case $3 in
      access)
        case \${ACCESS:-ok} in
          ok) cat "$STUB/payload"; exit 0 ;;
          notfound) echo "ERROR: (gcloud.secrets.versions.access) NOT_FOUND: Secret [projects/1/secrets/x] not found or has no versions." >&2; exit 1 ;;
          denied) echo "ERROR: (gcloud.secrets.versions.access) PERMISSION_DENIED: Permission 'secretmanager.versions.access' denied for resource 'projects/1/secrets/x/versions/latest' (or it may not exist)." >&2; exit 1 ;;
          disabled) echo "ERROR: (gcloud.secrets.versions.access) FAILED_PRECONDITION: Secret Version [projects/1/secrets/x/versions/1] is in DISABLED state." >&2; exit 1 ;;
          *) echo "ERROR: (gcloud.secrets.versions.access) UNAVAILABLE: connection reset by peer" >&2; exit 1 ;;
        esac ;;
      list) [ -n "$VERSIONS" ] && echo "projects/1/secrets/x/versions/1"; exit 0 ;;
      add) for a in "$@"; do case $a in --data-file=*) cp "\${a#--data-file=}" "$STUB/added" ;; esac; done; exit 0 ;;
    esac ;;
  "secrets describe") [ "$EXISTS" = 1 ] && exit 0; exit 1 ;;
  "secrets create" | "secrets add-iam-policy-binding") exit 0 ;;
esac
echo "unexpected gcloud call: $*" >&2
exit 2
`;

interface Ran { status: number | null; stdout: string; stderr: string }

describe('P19.45-T2 push switched on per environment: the keys from api-vapid-<env>, the deploy\'s half (ADR-0305)', () => {
  let stub: string;
  const keys = vapidKeys();
  const sound = `VAPID_PUBLIC_KEY=${keys.publicKey}\nVAPID_PRIVATE_KEY=${keys.privateKey}\nVAPID_SUBJECT=https://staging.agencyboost.id\n`;

  beforeEach(() => {
    stub = mkdtempSync(join(tmpdir(), 'ab-push-deploy-'));
    writeFileSync(join(stub, 'gcloud'), GCLOUD);
    chmodSync(join(stub, 'gcloud'), 0o755);
  });
  afterEach(() => rmSync(stub, { recursive: true, force: true }));

  /** bash with the stub first, node next, and the system's tools — never the operator's own gcloud. */
  const shell = (args: string[], env: Record<string, string> = {}): Ran => {
    const ran = spawnSync('bash', args, {
      encoding: 'utf8',
      env: { PATH: `${stub}:${dirname(process.execPath)}:/usr/bin:/bin`, STUB: stub, JOURNAL_STREAM: 'test', HOME: stub, ...env },
    });
    return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
  };
  const lib = (body: string, env?: Record<string, string>) => shell(['-c', `. '${LIB}'; ${body}`], env);
  const file = (name: string, text: string) => {
    const path = join(stub, name);
    writeFileSync(path, text);
    return path;
  };

  describe('vapid_problems — what deploy.sh and vapid.sh accept', () => {
    it('a sound file has none', () => {
      const ran = lib(`vapid_problems '${file('v', `# staging's push keys\n\n${sound}`)}'`);
      expect(ran.status).toBe(0);
      expect(ran.stdout).toBe('');
    });

    it('names every problem — a missing key, a short one, a key twice, a stranger — and never a value', () => {
      const ran = lib(`vapid_problems '${file('v', [
        `VAPID_PUBLIC_KEY=${keys.publicKey.slice(1)}`,
        `VAPID_PRIVATE_KEY=${keys.privateKey}`,
        `VAPID_PRIVATE_KEY=${keys.privateKey}`,
        'MONGODB_URI=mongodb://someone:hunter2@mongo:27017/agencyboost',
        `${keys.privateKey}`,
      ].join('\n'))}'`);
      expect(ran.stdout.trim().split('\n')).toEqual([
        'VAPID_PUBLIC_KEY is not 87 base64url characters starting B',
        'VAPID_PRIVATE_KEY is there twice',
        'it sets MONGODB_URI: only VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT belong in it',
        'a line that is not KEY=value',
        'VAPID_SUBJECT is missing',
      ]);
      expect(ran.stdout).not.toContain(keys.privateKey);
      expect(ran.stdout).not.toContain('hunter2');
    });

    it('refuses Windows line endings and a subject that is neither mailto: nor https://', () => {
      const ran = lib(`vapid_problems '${file('v', sound.replace('https://staging.agencyboost.id', 'ops@agencyboost.id').replace(/\n/g, '\r\n'))}'`);
      expect(ran.stdout.trim().split('\n')).toEqual(['it has Windows line endings', 'VAPID_SUBJECT is not a mailto: or https:// address']);
    });

    it('an empty version is three keys missing', () => {
      expect(lib(`vapid_problems '${file('v', '')}'`).stdout.trim().split('\n')).toEqual([
        'VAPID_PUBLIC_KEY is missing', 'VAPID_PRIVATE_KEY is missing', 'VAPID_SUBJECT is missing',
      ]);
    });
  });

  describe('append_vapid — the env file the API is given', () => {
    const apiEnv = 'NODE_ENV=staging\nMONGODB_DB_NAME=agencyboost_staging\nPORT=3001';

    it('appends the three keys under a line naming the secret, after a last line with no newline', () => {
      const target = file('api-staging.env', apiEnv);
      const ran = lib(`append_vapid '${target}' '${file('v', `# a comment the secret keeps\n${sound}`)}' staging`);
      expect(ran.status).toBe(0);
      expect(ran.stdout).toBe('');
      expect(readFileSync(target, 'utf8')).toBe(`${apiEnv}\n# Push (P19.45, ADR-0305): from the secret api-vapid-staging, appended by deploy.sh\n${sound}`);
    });

    it('refuses a malformed secret, appending nothing, with the reason deploy.sh aborts on', () => {
      const target = file('api-staging.env', `${apiEnv}\n`);
      const ran = lib(`append_vapid '${target}' '${file('v', `VAPID_PUBLIC_KEY=${keys.publicKey}\n`)}' staging`);
      expect(ran.status).toBe(1);
      expect(ran.stdout.trim()).toBe('the secret api-vapid-staging is malformed: VAPID_PRIVATE_KEY is missing; VAPID_SUBJECT is missing');
      expect(readFileSync(target, 'utf8')).toBe(`${apiEnv}\n`);
    });

    it('refuses keys in both secrets: one place for them', () => {
      const target = file('api-prod.env', `${apiEnv}\nVAPID_SUBJECT=https://agencyboost.id\n`);
      const ran = lib(`append_vapid '${target}' '${file('v', sound)}' prod`);
      expect(ran.status).toBe(1);
      expect(ran.stdout.trim()).toBe('api-env-prod sets VAPID keys as well as api-vapid-prod: keep them in api-vapid-prod alone');
    });
  });

  describe('fetch_optional_secret — absent is push off, a failed read is not', () => {
    const fetch = (access: string) => lib(`fetch_optional_secret api-vapid-staging '${join(stub, 'api-staging.env')}'`, { ACCESS: access });

    it('reads the latest version into a new file beside the env file', () => {
      file('payload', sound);
      const ran = fetch('ok');
      expect(ran.status).toBe(0);
      const path = ran.stdout.trim();
      expect(path.startsWith(join(stub, 'api-staging.env.'))).toBe(true);
      expect(readFileSync(path, 'utf8')).toBe(sound);
      expect(readFileSync(join(stub, 'calls'), 'utf8')).toBe('secrets versions access latest --secret=api-vapid-staging --quiet\n');
    });

    it.each(['notfound', 'denied', 'disabled'])('%s: nothing printed, nothing left behind, 0 — and the log says which', (access) => {
      const ran = fetch(access);
      expect(ran).toMatchObject({ status: 0, stdout: '' });
      expect(ran.stderr).toMatch(/no readable version of the secret api-vapid-staging: ERROR: \(gcloud\.secrets\.versions\.access\)/);
      expect(spawnSync('ls', [stub], { encoding: 'utf8' }).stdout.split('\n').filter((f) => f.startsWith('api-staging.env.'))).toEqual([]);
    });

    it('any other failure returns 1, so deploy.sh stops before the switch', () => {
      const ran = fetch('unavailable');
      expect(ran.status).toBe(1);
      expect(ran.stdout).toBe('');
      expect(ran.stderr).toMatch(/reading the secret api-vapid-staging failed: .*UNAVAILABLE/);
    });
  });

  describe('push_off_refusal — push that was on never goes off by accident (the permission review of 19.42–19.45)', () => {
    const refusal = (before: string, after: string, allowed: number) => lib(`push_off_refusal staging ${before} ${after} ${allowed}`);

    it('on → off without --allow-push-off: refused, naming the lost IAM binding, a disabled version and the way to mean it', () => {
      const ran = refusal('on', 'off', 0);
      expect(ran.status).toBe(1);
      expect(ran.stdout).toContain('push was on for staging and this deploy would switch it off: api-vapid-staging gave no keys.');
      expect(ran.stdout).toContain('api-runtime lost roles/secretmanager.secretAccessor on it (deploy/gcp/vapid.sh --project <id> staging applies it again)');
      expect(ran.stdout).toContain('its latest version is disabled or destroyed');
      expect(ran.stdout).toContain('deploy with --allow-push-off (allow_push_off in the deploy workflow)');
    });

    it('on → off with --allow-push-off: let through, as asked', () => {
      expect(refusal('on', 'off', 1)).toMatchObject({ status: 0, stdout: '' });
    });

    it.each([['off', 'off'], ['off', 'on'], ['on', 'on']])('%s → %s: nothing to refuse — a first deploy that never had push passes', (before, after) => {
      expect(refusal(before, after, 0)).toMatchObject({ status: 0, stdout: '' });
    });
  });

  describe('deploy/gcp/vapid.sh — the keys made once, per environment', () => {
    const calls = () => readFileSync(join(stub, 'calls'), 'utf8').trim().split('\n');

    it('makes a matching pair, creates api-vapid-<env> in Jakarta, adds it from a file, lets api-runtime read it — and never prints the private key', () => {
      const ran = shell([VAPID_SH, '--project', 'ab-test', 'staging']);
      expect(ran.stderr).not.toMatch(/^error:/m);
      expect(ran.status).toBe(0);
      const added = readFileSync(join(stub, 'added'), 'utf8');
      const value = (key: string) => new RegExp(`^${key}=(.*)$`, 'm').exec(added)![1];
      expect(lib(`vapid_problems '${join(stub, 'added')}'`).stdout).toBe('');
      const ecdh = createECDH('prime256v1');
      ecdh.setPrivateKey(Buffer.from(value('VAPID_PRIVATE_KEY'), 'base64url'));
      expect(ecdh.getPublicKey().toString('base64url')).toBe(value('VAPID_PUBLIC_KEY'));
      expect(value('VAPID_SUBJECT')).toBe('https://staging.agencyboost.id');
      expect(calls()).toEqual([
        'secrets describe api-vapid-staging --project=ab-test',
        'secrets create api-vapid-staging --project=ab-test --replication-policy=user-managed --locations=asia-southeast2 --labels=app=agencyboost',
        expect.stringMatching(/^secrets versions add api-vapid-staging --project=ab-test --data-file=\S+\/api-vapid-staging$/),
        'secrets add-iam-policy-binding api-vapid-staging --project=ab-test --member=serviceAccount:api-runtime@ab-test.iam.gserviceaccount.com --role=roles/secretmanager.secretAccessor',
      ]);
      const everything = `${ran.stdout}${ran.stderr}${calls().join('\n')}`;
      expect(everything).not.toContain(value('VAPID_PRIVATE_KEY'));
      expect(ran.stderr).toContain(value('VAPID_PUBLIC_KEY'));
      // The temporary directory went with the script.
      expect(existsSync(/--data-file=(\S+)/.exec(calls()[2])![1])).toBe(false);
    });

    it('a secret that already holds a version: no second key pair, only api-runtime\'s read access applied again — a half-done run finished', () => {
      const ran = shell([VAPID_SH, '--project', 'ab-test', 'prod'], { EXISTS: '1', VERSIONS: '1' });
      expect(ran.status).toBe(0);
      expect(ran.stderr).toMatch(/api-vapid-prod already holds a version/);
      expect(ran.stderr).toMatch(/No key pair is made, and its versions are untouched/);
      expect(ran.stderr).toMatch(/This finishes a run that stopped after adding the version/);
      expect(calls()).toEqual([
        'secrets describe api-vapid-prod --project=ab-test',
        'secrets versions list api-vapid-prod --project=ab-test --format=value(name) --limit=1',
        'secrets add-iam-policy-binding api-vapid-prod --project=ab-test --member=serviceAccount:api-runtime@ab-test.iam.gserviceaccount.com --role=roles/secretmanager.secretAccessor',
      ]);
      expect(existsSync(join(stub, 'added'))).toBe(false);
    });

    it('applying it again is the same call however many times, and --dry-run only prints it', () => {
      shell([VAPID_SH, '--project', 'ab-test', 'prod'], { EXISTS: '1', VERSIONS: '1' });
      shell([VAPID_SH, '--project', 'ab-test', 'prod'], { EXISTS: '1', VERSIONS: '1' });
      expect(calls().filter((c) => c.startsWith('secrets add-iam-policy-binding'))).toHaveLength(2);
      expect(calls().some((c) => c.startsWith('secrets versions add') || c.startsWith('secrets create'))).toBe(false);
      rmSync(join(stub, 'calls'));
      const dry = shell([VAPID_SH, '--project', 'ab-test', 'prod', '--dry-run'], { EXISTS: '1', VERSIONS: '1' });
      expect(dry.status).toBe(0);
      expect(dry.stderr).toContain('+ gcloud secrets add-iam-policy-binding api-vapid-prod');
      expect(calls().some((c) => c.startsWith('secrets add-iam-policy-binding'))).toBe(false);
    });

    it('uses one created with no version, and takes production for prod and a subject of the operator\'s', () => {
      const ran = shell([VAPID_SH, 'production', '--project', 'ab-test', '--subject', 'mailto:ops@agencyboost.id'], { EXISTS: '1' });
      expect(ran.status).toBe(0);
      expect(calls().some((c) => c.startsWith('secrets create'))).toBe(false);
      expect(calls()).toContainEqual(expect.stringMatching(/^secrets versions add api-vapid-prod /));
      expect(readFileSync(join(stub, 'added'), 'utf8')).toMatch(/^VAPID_SUBJECT=mailto:ops@agencyboost\.id$/m);
    });

    it('--dry-run changes nothing; a subject neither mailto: nor https:// is refused before anything changes', () => {
      expect(shell([VAPID_SH, '--project', 'ab-test', 'staging', '--dry-run']).status).toBe(0);
      expect(calls()).toEqual(['secrets describe api-vapid-staging --project=ab-test']);
      expect(existsSync(join(stub, 'added'))).toBe(false);
      rmSync(join(stub, 'calls'));
      const refused = shell([VAPID_SH, '--project', 'ab-test', 'staging', '--subject', 'ops@agencyboost.id']);
      expect(refused.status).toBe(1);
      expect(refused.stderr).toMatch(/VAPID_SUBJECT is not a mailto: or https:\/\/ address/);
      expect(calls()).toEqual(['secrets describe api-vapid-staging --project=ab-test']);
    });

    it('names an environment and a project', () => {
      expect(shell([VAPID_SH, 'staging']).stderr).toMatch(/--project is required/);
      expect(shell([VAPID_SH, '--project', 'ab-test']).stderr).toMatch(/name the environment/);
      expect(shell([VAPID_SH, '--project', 'ab-test', 'dev']).stderr).toMatch(/unknown argument: dev/);
    });
  });

  describe('deploy.sh and notify.sh, as written (they run as root on the VM, so they are read here)', () => {
    const deploy = readFileSync(join(DEPLOY, 'bin/deploy.sh'), 'utf8');
    const notify = readFileSync(join(DEPLOY, 'bin/notify.sh'), 'utf8');

    it('reads api-vapid-<env> after api-env-<env>\'s checks and before the env file is replaced, and aborts before the switch', () => {
      const fetchAt = deploy.indexOf('fetch_optional_secret "api-vapid-$env" "$env_file"');
      expect(fetchAt).toBeGreaterThan(deploy.indexOf('unfilled=$(unfilled_keys "$next")'));
      expect(fetchAt).toBeLessThan(deploy.indexOf('mv -f "$next" "$env_file"'));
      expect(deploy).toMatch(/abort_before_switch "could not read the secret api-vapid-\$env"/);
      expect(deploy).toMatch(/if ! problem=\$\(append_vapid "\$next" "\$vapid" "\$env"\); then\n\s+rm -f "\$next" "\$vapid"\n\s+abort_before_switch "\$problem"/);
    });

    it('push going off where it was on aborts before the switch unless --allow-push-off, which reaches the unit and the re-exec', () => {
      const refuseAt = deploy.indexOf('if ! problem=$(push_off_refusal "$env" "$push_before" "$push_after" "$allow_push_off"); then\n  rm -f "$next"\n  abort_before_switch "$problem"');
      expect(refuseAt).toBeGreaterThan(deploy.indexOf('push_after=off'));
      expect(refuseAt).toBeLessThan(deploy.indexOf('mv -f "$next" "$env_file"'));
      expect(deploy).toContain('--allow-push-off) allow_push_off=1; shift ;;');
      expect(deploy).toContain('if ((allow_push_off)); then unit_args+=(--allow-push-off); fi');
      expect(deploy).toContain('if ((allow_push_off)); then reexec_args+=(--allow-push-off); fi');
      expect(deploy).toContain('exec "$AB_HOME/bin/deploy.sh" "${reexec_args[@]}" "$image"');
      expect(deploy).not.toContain('::warning::push was on');
    });

    it('deploy.yml: a manual run\'s allow_push_off, off by default and never on a push, becomes --allow-push-off', () => {
      const workflow = readFileSync(join(__dirname, '../../.github/workflows/deploy.yml'), 'utf8');
      expect(workflow).toMatch(/ {6}allow_push_off:\n {8}description: .*\n {8}type: boolean\n {8}default: false/);
      expect(workflow).toContain("ALLOW_PUSH_OFF: ${{ github.event_name == 'workflow_dispatch' && inputs.allow_push_off }}");
      expect(workflow).toContain('if [ "$ALLOW_PUSH_OFF" = true ]; then push_off="--allow-push-off"; fi');
      expect(workflow).toContain('sudo /opt/agencyboost/bin/deploy.sh $VM_ENV --bundle \\"\\$HOME/$bundle\\" $push_off \'$IMAGE\'');
    });

    it('enables the timer after the switch, every deploy, and fails the deploy when it is not active or push is not as given', () => {
      const switchAt = deploy.indexOf('dc up --detach --no-deps "$service"\nif ! wait_healthy');
      const enableAt = deploy.indexOf('systemctl enable --now agencyboost-notify.timer');
      expect(switchAt).toBeGreaterThan(0);
      expect(enableAt).toBeGreaterThan(switchAt);
      expect(deploy).toContain('systemctl is-active --quiet agencyboost-notify.timer');
      expect(deploy).toContain('dc exec -T "$service" node dist/cli/push-notices.js --status');
      expect(deploy).toMatch(/die "\$env is deployed, but\$\{after_switch#;\}"/);
    });

    it('notify.sh skips an image that predates the push run before running it: never a failure every five minutes', () => {
      const check = notify.indexOf("node -e \"require('fs').accessSync('dist/cli/push-notices.js')\"");
      expect(check).toBeGreaterThan(0);
      expect(check).toBeLessThan(notify.indexOf('dc exec -T "$service" node dist/cli/push-notices.js ||'));
    });
  });
});
