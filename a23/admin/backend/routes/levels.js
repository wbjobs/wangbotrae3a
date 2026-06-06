const express = require('express');
const router = express.Router();
const {
  getAllLevels,
  getLevelById,
  createLevel,
  updateLevel,
  deleteLevel
} = require('../data/store');

router.get('/', (req, res) => {
  try {
    const levels = getAllLevels();
    res.json({
      success: true,
      data: levels
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: '获取关卡列表失败',
      error: err.message
    });
  }
});

router.get('/:id', (req, res) => {
  try {
    const { id } = req.params;
    const level = getLevelById(id);
    
    if (!level) {
      return res.status(404).json({
        success: false,
        message: '关卡不存在'
      });
    }
    
    res.json({
      success: true,
      data: level
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: '获取关卡详情失败',
      error: err.message
    });
  }
});

router.post('/', (req, res) => {
  try {
    const { name, description, blocks } = req.body;
    
    if (!name || name.trim() === '') {
      return res.status(400).json({
        success: false,
        message: '关卡名称不能为空'
      });
    }
    
    const newLevel = createLevel({ name, description, blocks });
    
    res.status(201).json({
      success: true,
      data: newLevel,
      message: '关卡创建成功'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: '创建关卡失败',
      error: err.message
    });
  }
});

router.put('/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, blocks } = req.body;
    
    const updatedLevel = updateLevel(id, { name, description, blocks });
    
    if (!updatedLevel) {
      return res.status(404).json({
        success: false,
        message: '关卡不存在'
      });
    }
    
    res.json({
      success: true,
      data: updatedLevel,
      message: '关卡更新成功'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: '更新关卡失败',
      error: err.message
    });
  }
});

router.delete('/:id', (req, res) => {
  try {
    const { id } = req.params;
    const deleted = deleteLevel(id);
    
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: '关卡不存在'
      });
    }
    
    res.json({
      success: true,
      message: '关卡删除成功'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: '删除关卡失败',
      error: err.message
    });
  }
});

module.exports = router;
