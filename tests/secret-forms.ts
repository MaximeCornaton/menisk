/**
 * The forms of a secret in a command line: the one list of what is hidden and of what stays in clear. The rows of the
 * rule (`tests/domain/redaction.test.ts`) and the run of the real program (`tests/cli/secret-forms.test.ts`) read the
 * same ones, and the docs name the same ones. Every secret holds `MARKER`, so that a test can search for it.
 */
export const MARKER = "fake";

interface HiddenForm {
  form: string;
  command: string[];
  /** The line as it is shown, its secrets told apart as `#d1`, `#d2`, in the order they are met. */
  hidden: string;
}

const PEM = "-----BEGIN PRIVATE KEY-----\nfake-pem-body\n-----END PRIVATE KEY-----";

const row = (form: string, command: string[], hidden: string): HiddenForm => ({
  form,
  command,
  hidden,
});

export const HIDDEN_FORMS: readonly HiddenForm[] = [
  // Variables.
  row("a variable in capitals", ["TOKEN=fake-abc", "npx", "tsc"], "TOKEN=#d1 npx tsc"),
  row("variables of env", ["env", "A=fake-1", "B=fake-2", "npx"], "env A=#d1 B=#d2 npx"),
  row(
    "after an = of an option",
    ["docker", "run", "--env=API_KEY=fake-key"],
    "docker run --env=API_KEY=#d1",
  ),
  row("capitals with a digit", ["_PRIVATE9=fake-x"], "_PRIVATE9=#d1"),
  row(
    "a name of any case",
    ["npm_config_token=fake-abc", "MyToken=fake-ab"],
    "npm_config_token=#d1 MyToken=#d2",
  ),
  row("a password", ["db_password=fake-abc"], "db_password=#d1"),
  row("a variable of auth", ["oauth=fake-abc", "tsc"], "oauth=#d1 tsc"),
  row("a variable of authorisation", ["authorisation=fake-abc"], "authorisation=#d1"),
  row("pass as a part of a name", ["DB_pass=fake-abc", "tsc"], "DB_pass=#d1 tsc"),
  row("pass after a change of case", ["dbPass=fake-abc", "tsc"], "dbPass=#d1 tsc"),
  row("PASS after a change of case", ["dbPASS=fake-abc", "tsc"], "dbPASS=#d1 tsc"),
  row("Pass after a capital", ["DBPass=fake-abc", "tsc"], "DBPass=#d1 tsc"),
  row("a name behind a dash", ["a-TOKEN=fake-abc"], "a-TOKEN=#d1"),
  row("a name with a hyphen, to env", ["env", "api-key=fake", "cmd"], "env api-key=#d1 cmd"),
  row("a value that holds a space", ["env", "a=fake fake-b", "tsc"], "env a=#d1 tsc"),
  row("a key of many lines", ["env", `PRIVATE_KEY=${PEM}`, "node"], "env PRIVATE_KEY=#d1 node"),
  row(
    "the same, after --env=",
    ["docker", "run", `--env=PRIVATE_KEY=${PEM}`],
    "docker run --env=PRIVATE_KEY=#d1",
  ),
  // Variables that only the wrapper tells apart from a word.
  row("any variable of env", ["env", "name=fake-abc", "tsc"], "env name=#d1 tsc"),
  row("after a plus", ["env", "path+=/x:fake", "tsc"], "env path+=#d1 tsc"),
  row("with an = in its value", ["env", "a=fake=c", "tsc"], "env a=#d1 tsc"),
  row("in env -S", ["env", "-S", "name=fake-abc npx tsc"], "env -S name=#d1 npx tsc"),
  row("glued to -S", ["env", "-Sname=fake-abc npx tsc"], "env -Sname=#d1 npx tsc"),
  row("glued to -S behind a flag", ["env", "-iSconn=fake npx tsc"], "env -iSconn=#d1 npx tsc"),
  row(
    "in --split-string=",
    ["env", "--split-string=name=fake-abc npx tsc"],
    "env --split-string=name=#d1 npx tsc",
  ),
  row(
    "after --split-string",
    ["env", "--split-string", "name=fake-abc npx tsc"],
    "env --split-string name=#d1 npx tsc",
  ),
  // Only `env` splits a text: the -S of another program is a word like any other, and its value ends with it.
  row(
    "after the -S of another program",
    ["tool", "-S", "token=fake-a fake-b", "env"],
    "tool -S token=#d1 env",
  ),
  row("an escaped space", ["sh", "-c", "TOKEN=fake\\ fake-b x"], "sh -c TOKEN=#d1"),
  // Inside one argument, what follows the secret goes with it.
  row("after a space inside one word", ["x", "--token fake-abc tail"], "x --token #d1"),
  row("a few in env -S", ["env", "-S", "a=fake-a b=fake-b npx tsc"], "env -S a=#d1 b=#d2 npx tsc"),
  row("twice in one word", ["sh", "-c", "A=fake A=fake x"], "sh -c A=#d1 A=#d1 x"),
  // Options.
  row("a long option with =", ["curl", "--token=fake-abc"], "curl --token=#d1"),
  row(
    "a long option and its next word",
    ["curl", "--password", "fake-abc", "-v"],
    "curl --password #d1 -v",
  ),
  row("an api key option", ["tool", "--api-key", "fake-abc"], "tool --api-key #d1"),
  row("an auth option", ["tool", "--auth-token=fake-abc"], "tool --auth-token=#d1"),
  row("an option in capitals", ["tool", "--SECRET", "fake-abc"], "tool --SECRET #d1"),
  row("an option of auth", ["tool", "--authToken", "fake-abc"], "tool --authToken #d1"),
  row("an option of pass", ["tool", "--pass", "fake-abc"], "tool --pass #d1"),
  row("a value with spaces after =", ["tool", "--password=fake fake-b"], "tool --password=#d1"),
  row("a key of many lines, next word", ["tool", "--private-key", PEM], "tool --private-key #d1"),
  row("a value that starts with a dash", ["tool", "--token", "-fake"], "tool --token #d1"),
  row("a password of one dash", ["tool", "-password=fake"], "tool -password=#d1"),
  row("a name with a dot", ["tool", "--db.password=fake"], "tool --db.password=#d1"),
  row("glued to -D", ["mvn", "-Dpassword=fake"], "mvn -Dpassword=#d1"),
  row("glued to -e", ["docker", "run", "-eTOKEN=fake", "img"], "docker run -eTOKEN=#d1 img"),
  row(
    "after a comma",
    ["helm", "--set", "a=b,auth.password=fake"],
    "helm --set a=b,auth.password=#d1",
  ),
  // Addresses.
  row("an address", ["curl", "https://user:fake-pass@host/path"], "curl https://#d1@host/path"),
  row(
    "an address of a token",
    ["git", "clone", "ssh://fake-token@host/r.git"],
    "git clone ssh://#d1@host/r.git",
  ),
  row("an address of any case", ["curl", "HTTPS://user:fake-pass@host"], "curl HTTPS://#d1@host"),
  row("a password with an @", ["curl", "https://user:fake@fake@host/x"], "curl https://#d1@host/x"),
  row("a scheme after a digit", ["x", "1https://fake-abc@host"], "x 1https://#d1@host"),
  row(
    "two addresses and a variable",
    ["sh", "-c", "git clone https://u:fake-a@h/r https://fake-b@h/s; TOKEN=fake-c tsc"],
    "sh -c git clone https://#d1@h/r https://#d2@h/s; TOKEN=#d3",
  ),
  row(
    "a password that holds the name of a secret",
    ["psql", "postgres://u:fake:Token:x@h"],
    "psql postgres://#d1",
  ),
  row(
    "a password that holds a secret setting",
    ["psql", "postgres://u:fake_secret=x@h"],
    "psql postgres://#d1",
  ),
  // Queries and settings.
  row("a query", ["curl", "host/p?token=fake-abc"], "curl host/p?token=#d1"),
  row("an api key in a query", ["curl", "https://h/?api-key=fake"], "curl https://h/?api-key=#d1"),
  row(
    "a longer name in a query",
    ["curl", "https://h/?x-api-key=fake"],
    "curl https://h/?x-api-key=#d1",
  ),
  row("an access key", ["curl", "https://h/?access-key=fake"], "curl https://h/?access-key=#d1"),
  row("a fragment", ["curl", "https://h/#access_token=fake"], "curl https://h/#access_token=#d1"),
  row(
    "the token of npm",
    ["npm", "config", "set", "//registry/:_authToken=fake"],
    "npm config set //registry/:_authToken=#d1",
  ),
  // Headers and bodies.
  row(
    "a header with Bearer",
    ["curl", "-H", "Authorization: Bearer fake-abc"],
    "curl -H Authorization: #d1",
  ),
  row(
    "authorization in lowercase",
    ["curl", "-H", "authorization:fake-abc"],
    "curl -H authorization:#d1",
  ),
  row(
    "a header of a proxy",
    ["curl", "-H", "proxy-authorization:Basic fake"],
    "curl -H proxy-authorization:#d1",
  ),
  row(
    "a scheme of its own",
    ["curl", "-H", "Authorization: ApiKey fake", "u"],
    "curl -H Authorization: #d1 u",
  ),
  row(
    "a header of parameters",
    ["curl", "-H", 'Authorization: Digest username="a", response="fake"'],
    "curl -H Authorization: #d1",
  ),
  row("a key header", ["curl", "-H", "X-Api-Key: fake-abc", "u"], "curl -H X-Api-Key: #d1 u"),
  row("a token header", ["curl", "-H", "Private-Token:fake-abc"], "curl -H Private-Token:#d1"),
  row(
    "a header in lowercase, with its space",
    ["curl", "-H", "x-auth-token: fake"],
    "curl -H x-auth-token: #d1",
  ),
  row("a header of one word", ["http", "u", "Apikey:fake-abc"], "http u Apikey:#d1"),
  row("a header glued to -H", ["curl", "-HX-Api-Key:fake"], "curl -HX-Api-Key:#d1"),
  row(
    "authorization glued to -H",
    ["curl", "-HAuthorization:Bearer fake"],
    "curl -HAuthorization:#d1",
  ),
  row("a JSON body", ["curl", "-d", '{"password": "fake", "u": 1}'], 'curl -d {"password": #d1'),
  row("an object with no quote on its name", ["tool", '{password:"fake"}'], "tool {password:#d1"),
  row(
    "a JSON body quoted twice",
    ["sh", "-c", 'curl -d "{\\"password\\":\\"fake\\"}" h'],
    'sh -c curl -d "{\\"password\\":#d1',
  ),
  // Inside a shell line.
  row("a variable", ["sh", "-c", "api_key=fake-abc true"], "sh -c api_key=#d1"),
  row("an option", ["sh", "-c", "curl --token fake-abc"], "sh -c curl --token #d1"),
  row("after a ;", ["sh", "-c", "cd a;TOKEN=fake-abc true"], "sh -c cd a;TOKEN=#d1"),
  row("a variable in quotes", ["sh", "-c", 'env "api_key=fake-abc"'], 'sh -c env "api_key=#d1'),
  row("an option in quotes", ["sh", "-c", 'x "--token" fake'], 'sh -c x "--token" #d1'),
  row(
    "after a backslash and a line",
    ["sh", "-c", "x --token \\\n fake"],
    "sh -c x --token \\\n #d1",
  ),
  row(
    "an option that env -S splits",
    ["env", "-S", "sh x --token", "fake"],
    "env -S sh x --token #d1",
  ),
  row(
    "a header in quotes",
    ["sh", "-c", "curl -H 'Authorization: ApiKey fake' host"],
    "sh -c curl -H 'Authorization: #d1",
  ),
  row(
    "a key header in quotes",
    ["sh", "-c", "curl -H 'X-Api-Key: fake-abc' host"],
    "sh -c curl -H 'X-Api-Key: #d1",
  ),
  row(
    "a whole header after an option",
    ["sh", "-c", "curl --auth-header 'Authorization: Bearer fake'"],
    "sh -c curl --auth-header '#d1",
  ),
  row(
    "a quoted value with a space",
    ["sh", "-c", 'run -e "TOKEN=a fake" i'],
    'sh -c run -e "TOKEN=#d1',
  ),
  row("quoted pieces that join", ["sh", "-c", 'TOKEN="a"fake x'], "sh -c TOKEN=#d1"),
  row("a quote inside a value", ["sh", "-c", 'x --password=a"b fake" y'], "sh -c x --password=#d1"),
  row(
    "after a stray quote",
    ["sh", "-c", '# don\'t\nt "--token" fake'],
    'sh -c # don\'t\nt "--token" #d1',
  ),
  row(
    "a stray quote in the value",
    ["sh", "-c", 't -H "X-Token: a\'fake"'],
    'sh -c t -H "X-Token: #d1',
  ),
  row(
    "a closing quote before the name",
    ["sh", "-c", 'x "x"TOKEN="fake b"'],
    'sh -c x "x"TOKEN=#d1',
  ),
  row("spaces around =", ["node", "-e", 'const token = "fake"'], "node -e const token = #d1"),
  row(
    "a named argument",
    ["python", "-c", 'connect(password = "fake")'],
    "python -c connect(password = #d1",
  ),
  // To the end of the argument, whatever it holds.
  row(
    "the header of a command substitution",
    ["sh", "-c", 'OUT="$(curl -H "Authorization: Bearer fake" h)"'],
    'sh -c OUT=#d1 -H "Authorization: #d2',
  ),
  row(
    "a variable whose value runs into a secret",
    ["curl", "-d", "USER=u&password=correct fake pass"],
    "curl -d USER=#d1",
  ),
  row("after a variable and a ;", ["bash", "-c", 'CI=1;password="one fake"'], "bash -c CI=#d1"),
  row("a connection string", ["x", "host=h password=a fake dbname=d"], "x host=h password=#d1"),
  row("a here-string", ["sh", "-c", "t --with-token <<< fake"], "sh -c t --with-token #d1"),
  row("a heredoc", ["sh", "-c", "t --with-token <<EOF\nfake\nEOF"], "sh -c t --with-token #d1"),
  // The next argument.
  row(
    "after a flag that says a secret",
    ["tool", "--no-auth", "-password", "fake"],
    "tool --no-auth #d1 #d2",
  ),
  row(
    "a password that reads as an option",
    ["tool", "--password", "-myPwdfake"],
    "tool --password #d1",
  ),
  row("after an = and nothing", ["tool", "--token=", "fake"], "tool --token= #d1"),
  row(
    "after a header cut from its value",
    ["curl", "-H", "Authorization: ", "fake"],
    "curl -H Authorization:  #d1",
  ),
  row("one dash and capitals", ["tool", "-PASSWORD", "fake"], "tool -PASSWORD #d1"),
  // Marks.
  row("== in a script", ["node", "-e", 'if (token == "fake") x()'], "node -e if (token == #d1"),
  row(":= in a script", ["go", "-e", 'password := "fake"'], "go -e password := #d1"),
  row("a shell quote of its own", ["sh", "-c", "PASSWORD=$'a fake'"], "sh -c PASSWORD=#d1"),
  row("an arrow", ["php", "-r", "['password' => 'fake']"], "php -r ['password' => #d1"),
  row(
    "a space before a colon",
    ["curl", "-d", '{"password" : "fake"}'],
    'curl -d {"password" : #d1',
  ),
  row(
    "a name in brackets",
    ["python", "-c", "os.environ['API_KEY']='fake'"],
    "python -c os.environ['API_KEY']=#d1",
  ),
  row("a list", ["tool", '["--token","fake"]'], 'tool ["--token"#d1'),
  row("a tag", ["tool", "<password>fake</password>"], "tool <password>#d1"),
  row("a header of //", ["curl", "-H", "X-Api-Key://fake"], "curl -H X-Api-Key:#d1"),
  // Variables of `env`, by its own rule.
  row("after a lone dash of env", ["env", "-", "conn=fake", "tsc"], "env - conn=#d1 tsc"),
  row("a variable of env with a hyphen", ["env", "my-conn=fake", "tsc"], "env my-conn=#d1 tsc"),
  row("a variable of env over lines", ["env", "conn=one\nfake", "tsc"], "env conn=#d1 tsc"),
  row("a variable glued to -e", ["docker", "run", "-eFOO=fake", "img"], "docker run -eFOO=#d1 img"),
];

interface ClearForm {
  form: string;
  /** What the pages quote for this form, between backticks: `tests/docs.test.ts` holds them to this. */
  docs: [string, ...string[]];
  command: string[];
}

const clear = (form: string, docs: ClearForm["docs"], command: string[]): ClearForm => ({
  form,
  docs,
  command,
});

/** What stays in clear: a test that finds one hidden says the pages are out of date. */
export const CLEAR_FORMS: readonly ClearForm[] = [
  clear("a bare argument", ["mysql ..."], ["mysql", "fake-abc"]),
  clear("a short option", ["-p ..."], ["mysql", "-p", "fake-abc"]),
  clear("a name that says nothing", ["build=..."], ["build=fake-abc", "tsc"]),
  clear("the user of an option", ["--user u:p"], ["curl", "--user", "u:fake"]),
  clear("the pass phrase of openssl", ["-passin pass:..."], ["openssl", "-passin", "pass:fake"]),
  clear("an account key", ["AccountKey=..."], ["az", "AccountKey=fake"]),
  clear("a signature", ["sig=..."], ["curl", "h/?sig=fake"]),
  clear("a token named for its form", ["--jwt"], ["tool", "--jwt", "fake"]),
  clear("a key that is only called a key", ["--key"], ["tool", "--key", "fake"]),
  clear("a cookie", ["Cookie: session=..."], ["curl", "-H", "Cookie: session=fake"]),
  clear(
    "the signature of a signed address",
    ["X-Amz-Signature=..."],
    ["curl", "h/?X-Amz-Signature=fake"],
  ),
  clear(
    "a password that is not the last part of its name",
    ["db_pass_prod=..."],
    ["tool", "db_pass_prod=fake"],
  ),
  clear("pass before a digit", ["user_pass2=..."], ["tool", "user_pass2=fake"]),
  clear("pass written into a longer word", ["mypass=..."], ["tool", "mypass=fake"]),
  clear("the program that gives a password", ["sshpass=..."], ["tool", "sshpass=fake"]),
  clear("a name outside ASCII", ["--clé"], ["tool", "--clé", "fake"]),
  clear("a default after ||", ["token || ..."], ["node", "-e", "t(x.token || 'fake')"]),
  clear("a default after ??", ["token ?? ..."], ["node", "-e", "t(x.token ?? 'fake')"]),
  clear(
    "a mark that stands apart from its option",
    ["--token = ..."],
    ["tool", "--token", "=", "fake"],
  ),
  clear("a name and its mark percent encoded", ["token%3D..."], ["curl", "h/?token%3Dfake"]),
  clear(
    "an address that is percent encoded",
    ["https%3A%2F%2F..."],
    ["tool", "u=https%3A%2F%2Fu%3Afake%40h"],
  ),
  clear("an address with no scheme", ["user:password@host"], ["psql", "u:fake@h/x"]),
  clear(
    "a name and a value that are two arguments",
    ["npm config set _authToken ..."],
    ["npm", "config", "set", "_authToken", "fake"],
  ),
  clear(
    "a name and its value as two words",
    ["echo password ..."],
    ["sh", "-c", "echo password fake"],
  ),
  clear(
    "a value given by another option",
    ["gh secret set TOKEN --body ..."],
    ["gh", "secret", "set", "TOKEN", "--body", "fake"],
  ),
  clear("two fields", ["name", "value"], ["kubectl", '{"name":"API_TOKEN","value":"fake"}']),
  clear(
    "a comma between a name and its value",
    ["h.set('Authorization', ...)"],
    ["node", "-e", "h.set('Authorization', 'fake')"],
  ),
  clear("an index that holds something", ["TOKEN[0]=..."], ["sh", "-c", "TOKEN[0]=fake"]),
  clear(
    "a tag with attributes",
    ['<password type="a">...'],
    ["tool", '<password type="a">fake</password>'],
  ),
  clear(
    "a name and its value in brackets",
    ["setToken('...')"],
    ["node", "-e", "setToken('fake')"],
  ),
  clear(
    "a lowercase name, a colon and no space",
    ["x-api-key:..."],
    ["curl", "-H", "x-api-key:fake"],
  ),
  clear(
    "a name of mixed case, a colon and no space",
    ["authToken:..."],
    ["curl", "-H", "authToken:fake"],
  ),
  clear("a value that starts with two dashes", ["--token --..."], ["tool", "--token", "--fake"]),
  clear(
    "the rest of a variable, after a blank",
    ['-e "CONN=a b"'],
    ["docker", "run", "-e", "CONN=one fake"],
  ),
  clear(
    "a here-string after a name that is no option",
    ["gh secret set API_TOKEN <<< ..."],
    ["sh", "-c", "gh secret set API_TOKEN <<< fake"],
  ),
  clear(
    "a header without its quotes",
    ["-H Authorization: Bearer ..."],
    ["curl", "-H", "Authorization:", "Bearer", "fake"],
  ),
  clear(
    "what parallel reads",
    ["parallel t --token ::: ..."],
    ["parallel", "-j1", "t", "--token", ":::", "fake"],
  ),
  clear(
    "an env written in the text of a shell",
    ['sh -c "env conn=... tsc"'],
    ["sh", "-c", "env conn=fake tsc"],
  ),
  clear("an address whose password holds a /", ["u:a/b@h"], ["psql", "postgres://u:a/fake@h/x"]),
  clear("an address whose password holds a ?", ["u:a?b@h"], ["psql", "postgres://u:a?fake@h/x"]),
  clear("an address whose password holds a #", ["u:a#b@h"], ["psql", "postgres://u:a#fake@h/x"]),
  clear(
    "an address whose password holds a quote",
    ["u:a'b@h"],
    ["psql", "postgres://u:a'fake@h/x"],
  ),
  clear(
    "an address whose password holds a blank",
    ["u:a b@h"],
    ["psql", "postgres://u:a fake@h/x"],
  ),
  clear(
    "an address whose slashes are escaped",
    [String.raw`https:\/\/u:p@h`],
    ["tool", String.raw`https:\/\/u:fake@h`],
  ),
];
