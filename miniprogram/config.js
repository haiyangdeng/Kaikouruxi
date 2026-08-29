const defaults = require('./config.example')

let local = {}
try {
  local = require('./config.local')
} catch (error) {
  local = {}
}

module.exports = Object.assign({}, defaults, local)

