const jwt = require('jsonwebtoken');
const User = require('../models/User');

module.exports = async function auth(req, res, next) {
  if (req.demo && process.env.PORTFOLIO_MODE === 'true') return next();
  try {
    const token = req.cookies.rt_session;
    if (!token) return res.status(401).json({ message: 'Please sign in to continue.' });
    const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string' || !/^[a-f\d]{24}$/i.test(payload.sub)) return res.status(401).json({ message: 'Your session is not valid. Please sign in again.' });
    const user = await User.findById(payload.sub);
    if (!user) return res.status(401).json({ message: 'Your session is no longer valid.' });
    if ((payload.v ?? 0) !== (user.sessionVersion ?? 0)) return res.status(401).json({ message: 'Your session has ended. Please sign in again.' });
    req.user = user;
    require('../services/devTestMode').runAuthenticated(req, next);
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
    }
    next(error);
  }
};
