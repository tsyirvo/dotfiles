# Client work, temporary. The client's .yarnrc.yml reads the GitHub Packages token from
# NODE_AUTH_TOKEN. The token stays in ~/.npmrc, out of this repo.
if test -r ~/.npmrc
    set -l token (string replace -rf '^//npm\.pkg\.github\.com/:_authToken=' '' <~/.npmrc)[1]
    set -q token[1]; and set -gx NODE_AUTH_TOKEN $token
end
