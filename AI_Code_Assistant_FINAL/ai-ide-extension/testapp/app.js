const express = require('express');
const app = express();
const utils = require('./utils');

app.get('/new-route', (req, res) => {
  res.send(utils.getMessage());
});

app.listen(3000, () => {
  console.log('Server is running on port 3000');
});