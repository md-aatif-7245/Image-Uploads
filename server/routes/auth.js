import { Router } from 'express';
import { config } from '../config.js';
import { checkPassword, issueToken } from '../middleware/auth.js';

const router = Router();

router.post('/unlock', (req, res) => {
  if (!config.password) {
    return res.status(500).json({
      error: 'The gallery password is not configured on the server (DOWNLOAD_PASSWORD).',
    });
  }

  const { password } = req.body || {};
  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Password is required.' });
  }

  if (!checkPassword(password)) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }

  const { token, expiresAt } = issueToken();
  return res.json({ token, expiresIn: Math.max(0, expiresAt - Date.now()) });
});

export default router;
