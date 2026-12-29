package com.teampulse.module.library;

import java.nio.ByteBuffer;

/** The adapter returns JSON numbers. Keep their precision across cache hits. */
final class EmbeddingVector {
    static final int MAX_DIMENSIONS=4096;
    private final double[] values;
    private final double norm;

    EmbeddingVector(double[] values){
        if(values.length<1||values.length>MAX_DIMENSIONS)throw new IllegalArgumentException("Invalid embedding dimensions");
        this.values=values.clone();
        double sum=0;
        for(double v:this.values)sum+=v*v;
        if(!Double.isFinite(sum))throw new IllegalArgumentException("Invalid embedding norm");
        norm=Math.sqrt(sum);
    }
    int dimensions(){return values.length;}

    double cosine(EmbeddingVector other){
        if(dimensions()!=other.dimensions())throw new IllegalArgumentException("Embedding dimension mismatch");
        // Match LlamaEmbedding.calculateCosineSimilarity, including its zero-vector convention.
        if(norm==0||other.norm==0)return norm==other.norm?1:0;
        double dot=0;
        for(int i=0;i<values.length;i++)dot+=values[i]*other.values[i];
        double score=dot/(norm*other.norm);
        if(!Double.isFinite(score))throw new IllegalArgumentException("Invalid embedding similarity");
        return score;
    }

    byte[] bytes(){
        var buffer=ByteBuffer.allocate(values.length*Double.BYTES);
        buffer.asDoubleBuffer().put(values);
        return buffer.array();
    }

    static EmbeddingVector decode(byte[] bytes,int dimensions){
        if(dimensions<1||dimensions>MAX_DIMENSIONS||bytes.length!=dimensions*Double.BYTES)
            throw new IllegalArgumentException("Invalid stored embedding size");
        double[] values=new double[dimensions];
        ByteBuffer.wrap(bytes).asDoubleBuffer().get(values);
        return new EmbeddingVector(values);
    }
}
