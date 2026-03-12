const pool = require('./database');
const { savedSearchesService } = require('./saved-searches-schema');

// Export the service from the schema file
module.exports = savedSearchesService;