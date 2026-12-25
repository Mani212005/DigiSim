/**
 * @file solveCircuit.js
 * @description Solves one circuit with the app's own solvers: canvas JSON ({ nodes, edges }) on
 * standard input, the report from src/logic/simulation/solveReport.ts on standard output.
 *
 * Usage: node frontend/scripts/solveCircuit.js < circuit.json
 */

const fs = require('fs');
require('./requireTs');
const { solveCircuit } = require('../src/logic/simulation/solveReport');

const { nodes, edges } = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify(solveCircuit(nodes, edges)));
